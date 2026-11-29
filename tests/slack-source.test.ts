import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { BrandStore } from "@/brand-store";
import type { Proposal } from "@/domain";
import {
  createSlackClient,
  SlackApiError,
  type SlackSyncCursor,
  selectSlackChannels,
  slackRecordsToRawSources,
  syncSlack,
  type SlackClient,
} from "@/connectors/slack";
import { InMemoryBrandStore } from "@/intel/brand-store";
import { fixtureFetcher } from "@/intel/connectors";
import { FakeLlm } from "@/intel/llm";
import { runOnboarding } from "@/intel/agents/onboarding";
import { slackRawSources, slackScopeFromTargets, syncSlackSource } from "@/brand-service/sync-slack";
import { testService, testStore, uniqueBrand } from "./helpers";

type Msg = Record<string, unknown> & { ts: string };

/** In-memory Slack workspace answering the Web API methods the Slack Source calls. */
function fakeSlack() {
  const channels = [
    { id: "C1", name: "marketing", is_member: true },
    { id: "C2", name: "design", is_private: true, is_member: true },
    { id: "C3", name: "hr", is_member: true },
    { id: "C4", name: "random", is_member: false },
  ];
  const history: Record<string, Msg[]> = {
    C1: [
      { ts: "1764000000.000100", user: "U1", text: "We never show guests' faces. Ask <@U2>", reply_count: 2, latest_reply: "1764000300.000100" },
      { ts: "1764000100.000100", subtype: "channel_join", user: "U2", text: "joined" },
      { ts: "1764000200.000100", user: "U2", text: "Brand guide", files: [{ id: "F1", name: "voice.md", title: "Voice guide", mimetype: "text/markdown", filetype: "markdown", permalink: "https://acme.slack.com/files/U2/F1/voice.md", url_private_download: "https://files.slack.com/files-pri/T1-F1/voice.md" }] },
    ],
    C2: [{ ts: "1764000400.000100", user: "U1", text: "Accent is <https://acme.com/colors|#DDF299>" }],
    C3: [{ ts: "1764000500.000100", user: "U1", text: "salary bands" }],
  };
  const replies: Record<string, Msg[]> = {
    "1764000000.000100": [
      { ts: "1764000250.000100", user: "U2", text: "Agreed, no alcohol either", thread_ts: "1764000000.000100" },
      { ts: "1764000300.000100", user: "U1", text: "Ever.", thread_ts: "1764000000.000100" },
    ],
  };
  const users: Record<string, string> = { U1: "Jamil", U2: "Anna" };
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const page = <T>(items: T[], params: Record<string, unknown>, key: string) => {
    const start = Number(params.cursor ?? 0);
    const size = 1;
    const next = start + size < items.length ? String(start + size) : "";
    return { ok: true, [key]: items.slice(start, start + size), response_metadata: { next_cursor: next } };
  };
  const after = (ts: string, oldest: unknown) => !oldest || Number(ts) > Number(oldest);
  const client: SlackClient = {
    async api(method, params = {}) {
      calls.push({ method, params });
      if (method === "auth.test") return { ok: true, url: "https://acme.slack.com/" };
      if (method === "conversations.list") return page(channels, params, "channels");
      if (method === "users.info") return { ok: true, user: { profile: { display_name: users[String(params.user)] } } };
      if (method === "conversations.history") {
        const msgs = (history[String(params.channel)] ?? []).filter((m) => after(m.ts, params.oldest));
        return page([...msgs].reverse(), params, "messages");
      }
      if (method === "conversations.replies") {
        const parent = Object.values(history).flat().find((m) => m.ts === params.ts)!;
        return page([parent, ...(replies[String(params.ts)] ?? []).filter((m) => after(m.ts, params.oldest))], params, "messages");
      }
      throw new Error(`unexpected ${method}`);
    },
    async download(url) {
      expect(url).toBe("https://files.slack.com/files-pri/T1-F1/voice.md");
      return new TextEncoder().encode("# Voice\nWarm, never salesy.");
    },
  };
  return { client, history, replies, calls };
}

const now = () => new Date("2025-11-25T12:00:00Z");

describe("Slack Brand Source", () => {
  it("uses watched channels by default and keeps admin exclusions", () => {
    vi.stubEnv("SLACK_SOURCE_CHANNELS", "");
    vi.stubEnv("SLACK_WATCH_CHANNELS", "marketing,#design");
    try {
      expect(slackScopeFromTargets()).toEqual({ include: ["marketing", "design"], exclude: [] });
      vi.stubEnv("SLACK_SOURCE_EXCLUDE", "hr");
      expect(slackScopeFromTargets({ slack: "marketing,hr" })).toEqual({ include: ["marketing", "hr"], exclude: ["hr"] });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("selects accessible channels in scope and reports exclusions and non-member channels", () => {
    const all = [
      { id: "C1", name: "marketing", isPrivate: false, isMember: true },
      { id: "C3", name: "hr", isPrivate: false, isMember: true },
      { id: "C4", name: "random", isPrivate: false, isMember: false },
    ];
    expect(selectSlackChannels(all, { exclude: ["#hr"] })).toEqual({
      selected: [all[0]],
      skipped: [
        { channel: "hr", reason: "excluded by an admin" },
        { channel: "random", reason: "the app is not a member (/invite it to read)" },
      ],
    });
    expect(selectSlackChannels(all, { include: ["C3"] }).selected).toEqual([all[1]]);
  });

  it("backfills messages, thread replies and shared files with author, time, channel and permalink", async () => {
    const { client, calls } = fakeSlack();
    const result = await syncSlack(client, { brand: "acme", scope: { exclude: ["hr"] }, now });
    expect(result.channels.map((c) => c.name)).toEqual(["marketing", "design"]);
    expect(calls.some((c) => c.method === "conversations.history" && c.params.channel === "C3")).toBe(false);
    const byId = Object.fromEntries(result.records.map((r) => [r.id, r]));
    expect(Object.keys(byId).sort()).toEqual(
      ["C1:1764000000.000100", "C1:1764000200.000100", "C1:1764000250.000100", "C1:1764000300.000100", "C2:1764000400.000100"].sort(),
    );
    expect(byId["C1:1764000000.000100"]).toMatchObject({
      kind: "slack",
      containerId: "C1",
      containerName: "marketing",
      threadId: "1764000000.000100",
      authorId: "U1",
      authorName: "Jamil",
      postedAt: "2025-11-24T16:00:00.000Z",
      permalink: "https://acme.slack.com/archives/C1/p1764000000000100",
      text: "We never show guests' faces. Ask @Anna",
      status: "unreviewed",
    });
    expect(byId["C1:1764000250.000100"]).toMatchObject({
      authorName: "Anna",
      threadId: "1764000000.000100",
      permalink: "https://acme.slack.com/archives/C1/p1764000250000100?thread_ts=1764000000.000100&cid=C1",
    });
    expect(byId["C1:1764000200.000100"].files).toEqual([
      { id: "F1", name: "Voice guide", mimetype: "text/markdown", permalink: "https://acme.slack.com/files/U2/F1/voice.md", text: "# Voice\nWarm, never salesy." },
    ]);
    expect(byId["C2:1764000400.000100"].text).toBe("Accent is #DDF299 (https://acme.com/colors)");
    expect(result.cursor.channels.C1).toEqual({ latest: "1764000200.000100", threads: { "1764000000.000100": "1764000300.000100" } });
  });

  it("incremental sync reads only new messages and new replies in active threads", async () => {
    const slack = fakeSlack();
    const first = await syncSlack(slack.client, { brand: "acme", scope: { include: ["marketing"] }, now });
    slack.history.C1.push({ ts: "1764000600.000100", user: "U2", text: "Launch copy is lowercase" });
    slack.replies["1764000000.000100"].push({ ts: "1764000700.000100", user: "U2", text: "Also no kids", thread_ts: "1764000000.000100" });
    const second = await syncSlack(slack.client, { brand: "acme", scope: { include: ["marketing"] }, cursor: first.cursor, now });
    expect(second.records.map((r) => r.id).sort()).toEqual(["C1:1764000600.000100", "C1:1764000700.000100"]);
    const third = await syncSlack(slack.client, { brand: "acme", scope: { include: ["marketing"] }, cursor: second.cursor, now });
    expect(third.records).toEqual([]);
    const late = await syncSlack(slack.client, { brand: "acme", scope: { include: ["marketing"] }, cursor: second.cursor, now: () => new Date("2026-03-01T00:00:00Z") });
    expect(late.cursor.channels.C1.threads).toEqual({});
  });

  it("turns conversations into RawSources cited by permalink", async () => {
    const { records } = await syncSlack(fakeSlack().client, { brand: "acme", scope: { include: ["marketing"] }, now });
    const sources = slackRecordsToRawSources("acme", records);
    expect(sources.map((s) => s.url)).toEqual([
      "https://acme.slack.com/archives/C1/p1764000000000100",
      "https://acme.slack.com/archives/C1/p1764000200000100",
    ]);
    expect(sources[0].text).toBe(
      [
        "#marketing",
        "[2025-11-24 16:00 UTC] Jamil: We never show guests' faces. Ask @Anna",
        "  ↳ [2025-11-24 16:04 UTC] Anna: Agreed, no alcohol either",
        "  ↳ [2025-11-24 16:05 UTC] Jamil: Ever.",
      ].join("\n"),
    );
    expect(sources[1].text).toContain("[file] Voice guide (text/markdown) https://acme.slack.com/files/U2/F1/voice.md\n    # Voice");
    expect(slackRecordsToRawSources("acme", records, { maxChars: 10 })).toHaveLength(1);
  });

  it("feeds Slack conversations into the onboarding compiler as citable Sources", async () => {
    const { records } = await syncSlack(fakeSlack().client, { brand: "qontext", scope: { include: ["marketing"] }, now });
    const extraSources = slackRecordsToRawSources("qontext", records).map((s) => ({ ...s, kind: "slack" as const, assets: [] }));
    const llm = new FakeLlm(JSON.parse(readFileSync("tests/fixtures/onboarding/qontext-llm.json", "utf8")));
    const run = await runOnboarding(
      { store: new InMemoryBrandStore(), llm, fetcher: fixtureFetcher("tests/fixtures/websites/qontext"), now: () => new Date("2026-11-28T12:00:00Z") },
      "https://qontext.ai",
      { maxImages: 2, extraSources },
    );
    expect(run.files.length).toBeGreaterThan(0);
    const digest = llm.calls.flatMap((c) => c.parts?.map((p) => ("text" in p ? p.text : "")) ?? []).join("\n");
    expect(digest).toContain("slack:acme.slack.com/archives/C1/p1764000000000100");
    expect(digest).toContain("We never show guests' faces");
  });

  it("Slack client retries rate limits and never sends the token outside Slack", async () => {
    const seen: string[] = [];
    let n = 0;
    const fakeFetch = (async (url: string | URL) => {
      seen.push(String(url));
      if (n++ === 0) return new Response("", { status: 429, headers: { "retry-after": "2" } });
      return Response.json({ ok: true, channels: [] });
    }) as typeof fetch;
    const waits: number[] = [];
    const client = createSlackClient("xoxb-test", { fetch: fakeFetch, sleep: async (ms) => void waits.push(ms) });
    await expect(client.api("conversations.list")).resolves.toMatchObject({ ok: true });
    expect(waits).toEqual([2000]);
    await expect(client.download("https://evil.example.com/f")).rejects.toThrow(/Refusing/);
    expect(seen).toEqual(["https://slack.com/api/conversations.list", "https://slack.com/api/conversations.list"]);
    const failing = createSlackClient("xoxb-test", { fetch: (async () => Response.json({ ok: false, error: "missing_scope" })) as typeof fetch });
    await expect(failing.api("conversations.history")).rejects.toThrow("Slack conversations.history failed: missing_scope");
  });

  describe("brand-service.syncSlack (ClickHouse)", () => {
    const store = testStore();
    afterAll(() => store.close());

    it("persists unreviewed records, a cursor and a sync run, then only appends new or changed activity", async () => {
      const brand = uniqueBrand("slack");
      const slack = fakeSlack();
      const scope = slackScopeFromTargets({ slack: "*", slackExclude: "hr" });
      const first = await syncSlackSource({ store, slack: slack.client }, brand, { scope });
      expect(first).toMatchObject({
        brand,
        kind: "slack",
        status: "ok",
        counts: { new: 5, changed: 0, unchanged: 0, skipped: 2, failed: 0 },
        channels: [
          { id: "C1", name: "marketing", backfilled: true },
          { id: "C2", name: "design", backfilled: true },
        ],
        skipped: [
          { channel: "hr", reason: "excluded by an admin" },
          { channel: "random", reason: "the app is not a member (/invite it to read)" },
        ],
        failed: [],
        changeReviews: [],
        cursor: { channels: { C1: { latest: "1764000200.000100" } } },
      });
      expect(first.error).toBeUndefined();
      const stored = await store.listSourceRecords(brand, "slack");
      expect(stored).toHaveLength(5);
      expect(stored.every((r) => r.status === "unreviewed")).toBe(true);
      expect(stored[0]).toMatchObject({ id: "C1:1764000000.000100", authorName: "Jamil", containerName: "marketing" });
      expect(await store.readSourceCursor(brand, "slack")).toMatchObject({ channels: { C1: { latest: "1764000200.000100" } } });
      expect(await store.listFiles(brand)).toEqual([]);

      slack.history.C1.push({ ts: "1764000600.000100", user: "U2", text: "Launch copy is lowercase" });
      const second = await syncSlackSource({ store, slack: slack.client }, brand, { scope });
      expect(second.counts).toEqual({ new: 1, changed: 0, unchanged: 0, skipped: 2, failed: 0 });
      expect(second.channels.every((c) => !c.backfilled)).toBe(true);
      expect(await store.listSourceRecords(brand, "slack")).toHaveLength(6);

      slack.history.C2[0].text = "Accent is lime";
      const rebackfill = Object.assign(Object.create(store) as BrandStore, { readSourceCursor: async () => null });
      const third = await syncSlackSource({ store: rebackfill, slack: slack.client }, brand, { scope });
      expect(third.counts).toMatchObject({ new: 0, changed: 1, unchanged: 5 });
      expect((await store.listSourceRecords(brand, "slack", { ids: ["C2:1764000400.000100"] }))[0].text).toBe("Accent is lime");

      const sources = await slackRawSources(store, brand, ["C2"]);
      expect(sources.map((s) => s.url)).toEqual(["https://acme.slack.com/archives/C2/p1764000400000100"]);

      const status = await testService(store).slackSyncStatus(brand);
      expect(status).toMatchObject({ brand, kind: "slack", state: "ok", lastRun: { id: third.id }, lastSuccessAt: third.finishedAt });
      expect(status.nextRetryAt).toBeUndefined();
    });

    it("keeps reading other channels when one fails, keeps its checkpoint and says how to fix it", async () => {
      const brand = uniqueBrand("slack");
      const slack = fakeSlack();
      const client: SlackClient = {
        ...slack.client,
        api: async (method, params = {}) => {
          if (method === "conversations.history" && params.channel === "C2") throw new SlackApiError(method, "missing_scope");
          return slack.client.api(method, params);
        },
      };
      const run = await syncSlackSource({ store, slack: client }, brand, { scope: { exclude: ["hr"] } });
      expect(run.status).toBe("partial");
      expect(run.channels.map((c) => c.name)).toEqual(["marketing"]);
      expect(run.counts).toMatchObject({ new: 4, failed: 1 });
      expect(run.failed).toEqual([{ item: "#design", channel: "design", error: expect.objectContaining({ code: "missing_scope", retryable: false }) }]);
      expect(run.error?.action).toMatch(/files:read.*reinstall/);
      expect((run.cursor as SlackSyncCursor).channels.C2).toBeUndefined();
    });

    it("records a failed run with retry state instead of throwing", async () => {
      const brand = uniqueBrand("slack");
      const now = () => new Date("2026-11-29T02:00:00.000Z");
      const offline: SlackClient = { api: async () => Promise.reject(new TypeError("fetch failed")), download: async () => new Uint8Array() };
      const run = await syncSlackSource({ store, slack: offline }, brand, { now });
      expect(run).toMatchObject({
        status: "failed",
        counts: { new: 0, failed: 0 },
        cursor: null,
        error: { code: "network_error", retryable: true, retryAt: "2026-11-29T02:01:00.000Z", action: "Retries automatically on the next sync." },
      });
      const status = await testService(store).slackSyncStatus(brand);
      expect(status).toMatchObject({ state: "failed", nextRetryAt: "2026-11-29T02:01:00.000Z", cursor: null });
      expect(status.lastSuccessAt).toBeUndefined();

      const unconnected = await testService(store).syncSlack(brand);
      expect(unconnected).toMatchObject({ status: "failed", error: { code: "not_connected", retryable: false, action: expect.stringMatching(/SLACK_BOT_TOKEN/) } });
    });

    it("opens Change reviews for new activity when asked, and records their ids", async () => {
      const brand = uniqueBrand("slack");
      const seen: string[] = [];
      const run = await syncSlackSource({ store, slack: fakeSlack().client }, brand, {
        scope: { include: ["marketing"] },
        propose: async (source) => {
          seen.push(source.url);
          return source.text.includes("faces") ? ({ id: "prop-faces" } as Proposal) : null;
        },
      });
      expect(seen).toEqual(["https://acme.slack.com/archives/C1/p1764000000000100", "https://acme.slack.com/archives/C1/p1764000200000100"]);
      expect(run.changeReviews).toEqual(["prop-faces"]);
      expect(await store.listFiles(brand)).toEqual([]);
    });
  });
});
