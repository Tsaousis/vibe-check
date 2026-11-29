import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import {
  createSlackClient,
  selectSlackChannels,
  slackRecordsToRawSources,
  syncSlack,
  type SlackClient,
} from "@/connectors/slack";
import { InMemoryBrandStore } from "@/intel/brand-store";
import { fixtureFetcher } from "@/intel/connectors";
import { FakeLlm } from "@/intel/llm";
import { runOnboarding } from "@/intel/agents/onboarding";
import { slackRawSources, slackScopeFromTargets } from "@/brand-service/sync-slack";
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

    it("persists unreviewed records and a cursor, then only appends new activity", async () => {
      const brand = uniqueBrand("slack");
      const slack = fakeSlack();
      const service = testService(store);
      const scope = slackScopeFromTargets({ slackExclude: "hr" });
      const first = await (await import("@/brand-service/sync-slack")).syncSlackSource({ store, slack: slack.client }, brand, { scope });
      expect(first).toEqual({
        channels: [
          { id: "C1", name: "marketing", backfilled: true },
          { id: "C2", name: "design", backfilled: true },
        ],
        skipped: [
          { channel: "hr", reason: "excluded by an admin" },
          { channel: "random", reason: "the app is not a member (/invite it to read)" },
        ],
        records: 5,
      });
      const stored = await store.listSourceRecords(brand, "slack");
      expect(stored).toHaveLength(5);
      expect(stored.every((r) => r.status === "unreviewed")).toBe(true);
      expect(stored[0]).toMatchObject({ id: "C1:1764000000.000100", authorName: "Jamil", containerName: "marketing" });
      expect(await store.readSourceCursor(brand, "slack")).toMatchObject({ channels: { C1: { latest: "1764000200.000100" } } });
      expect(await store.listFiles(brand)).toEqual([]);

      slack.history.C1.push({ ts: "1764000600.000100", user: "U2", text: "Launch copy is lowercase" });
      const second = await (await import("@/brand-service/sync-slack")).syncSlackSource({ store, slack: slack.client }, brand, { scope });
      expect(second.records).toBe(1);
      expect(second.channels.every((c) => !c.backfilled)).toBe(true);
      expect(await store.listSourceRecords(brand, "slack")).toHaveLength(6);

      const sources = await slackRawSources(store, brand, ["C2"]);
      expect(sources.map((s) => s.url)).toEqual(["https://acme.slack.com/archives/C2/p1764000400000100"]);
      await expect(service.syncSlack(brand)).rejects.toThrow(/SLACK_BOT_TOKEN/);
    });
  });
});
