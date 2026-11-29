import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Llm } from "@/ai";
import { APPROVAL_PATH } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import { GRAPH_PATH, type BrandGraph } from "@/intel/agents/onboarding";
import { handleMessage, type SlackMessage } from "@/slack/flow";
import { routeIntent } from "@/slack/intents";
import { curatorLlm, testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const BOT = "U0VIBE";
let brand: string;

async function seedArbioAs(s: BrandStore, id: string) {
  const root = path.resolve("fixtures/brands/arbio/files");
  const walk = async (dir: string): Promise<string[]> =>
    (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])))).flat();
  for (const full of (await walk(root)).sort()) {
    await s.writeFile({ brand: id, path: path.relative(root, full).split(path.sep).join("/"), content: await readFile(full, "utf8"), source: "seed", author: "fixture" });
  }
}

beforeAll(async () => {
  brand = uniqueBrand("intent");
  await seedArbioAs(store, brand);
});
afterAll(() => store.close());

function mention(text: string, files?: SlackMessage["files"]): SlackMessage {
  return { brand, text: `<@${BOT}> ${text}`, user: "U0COSTO", userName: "costo", channel: "C0MKT", channelName: "marketing", ts: "1764367200.000100", botUserId: BOT, files };
}

const judge = (score: number, calls: string[] = []): Llm => ({
  async generate(req) {
    calls.push(req.task ?? "");
    return JSON.stringify({ score, issues: [] });
  },
});

const opts = { isWatched: () => false, store };

describe("Slack mention intents", () => {
  it.each([
    ["what accent colour do we use?", "ask"],
    ["Should we show guests' faces?", "ask"],
    ["check: Your cosy Kreuzberg loft, fully managed.", "validate"],
    ["is this on brand? Book now!!!", "validate"],
    ["why no hotel lobbies?", "explain"],
    ["what's the source for the lime accent", "explain"],
    ["how confident are we about warm light?", "explain"],
    ["bro, we don't do it this way. No faces of guests, and no alcohol. Ever.", "propose"],
    ["Do not use neon in any visual.", "propose"],
  ])("routes %j to %s", (text, intent) => {
    expect(routeIntent(text)).toBe(intent);
  });

  it("an image shared with a bare mention is validated", () => {
    expect(routeIntent("", [{ name: "a.png", mimetype: "image/png", url: "https://files.slack.com/a.png" }])).toBe("validate");
  });

  it("answers a Brand question with sourced Rules and opens no Proposal", async () => {
    const calls: string[] = [];
    const result = await handleMessage(testService(store, judge(0, calls)), mention("what accent colour do we use?"), opts);
    expect(result.kind).toBe("reply");
    if (result.kind !== "reply") return;
    expect(result.text).toMatch(/^From the Brand home:/);
    expect(result.text).toContain("Arbio Lime · #DDF299 · Brand accent");
    expect(result.text).toContain("`identity/colors.md` (high confidence) [src: css:https://arbio.com/dist/assets/main-BEICXDXW.css]");
    expect(calls).toEqual([]);
    expect(await store.listProposals(brand)).toEqual([]);
  });

  it("says so when the Brand home has no answer instead of inventing one", async () => {
    const result = await handleMessage(testService(store), mention("what's our policy on podcasts?"), opts);
    expect(result).toMatchObject({ kind: "reply", text: expect.stringMatching(/doesn't say anything about that yet/) });
  });

  it("explains the Source and Confidence behind a Rule", async () => {
    const result = await handleMessage(testService(store), mention("why no hotel lobbies?"), opts);
    expect(result.kind).toBe("reply");
    if (result.kind !== "reply") return;
    expect(result.text).toContain("*Rule:* Never use hotel lobbies, reception desks or anonymous corridors.");
    expect(result.text).toMatch(/\*File:\* `identity\/imagery\.md` v1, line \d+/);
    expect(result.text).toContain("• web: https://arbio.com/en/arbio-for-guests");
    expect(result.text).toContain("*Confidence:* medium for the whole File, updated 2026-11-28");
    expect(result.text).toContain("*Last changed by:* fixture (seed)");
  });

  it("validates content with brand-police and returns the Verdict", async () => {
    const calls: string[] = [];
    const result = await handleMessage(testService(store, judge(86, calls)), mention("check this LinkedIn post: Your Kreuzberg apartment, fully managed and ready when you are."), opts);
    expect(result).toEqual({ kind: "reply", text: "*Verdict: pass* (86/100)\nNo Rule issues found." });
    expect(calls).toContain("brand-police.judge");
    const [event] = await store.listEvents(brand, { tool: "brand_police" });
    expect(event).toMatchObject({ client: "slack" });
  });

  it("validates a shared image via the bot's file download", async () => {
    const downloaded: string[] = [];
    const png = new Uint8Array(await readFile("fixtures/brands/telli/assets/logo/telli-favicon-dark.png"));
    const result = await handleMessage(
      testService(store, judge(40)),
      mention("", [{ name: "post.png", mimetype: "image/png", url: "https://files.slack.com/files-pri/T1-F9/post.png" }]),
      { ...opts, download: async (url) => (downloaded.push(url), png) },
    );
    expect(downloaded).toEqual(["https://files.slack.com/files-pri/T1-F9/post.png"]);
    expect(result).toMatchObject({ kind: "reply", text: expect.stringMatching(/^\*Verdict: (fail|needs human)\*/) });
  });

  it("is honest about files it cannot check from Slack", async () => {
    const result = await handleMessage(testService(store), mention("check this", [{ name: "cut.mp4", mimetype: "video/mp4", url: "https://files.slack.com/x.mp4" }]), opts);
    expect(result).toMatchObject({ kind: "reply", text: expect.stringMatching(/not video\/mp4 files yet/) });
  });

  it("prefers the approved Brand graph, with per-atom Confidence and Sources", async () => {
    const id = uniqueBrand("intent-ctx");
    const graph: BrandGraph = {
      version: 1,
      brand: id,
      brand_name: "Example",
      generated_at: "2026-11-29T00:00:00.000Z",
      atoms: [
        { id: "a-faces", pillar: "expression", topic: "imagery", kind: "rule", statement: "Never show guests' faces.", entities: [], relationships: [], sources: ["slack:acme.slack.com/archives/C1/p1764000000000100"], confidence: 0.9, stability: "slow" },
      ],
    };
    const written = await store.writeFile({ brand: id, path: GRAPH_PATH, content: JSON.stringify(graph), source: "test", author: "test" });
    await store.writeFile({ brand: id, path: APPROVAL_PATH, content: JSON.stringify({ status: "approved", approved_at: "2026-11-29T01:00:00.000Z", approved_by: "costas", graph_version: written.version }), source: "test", author: "test" });
    const service = testService(store);
    const asked = await handleMessage(service, { ...mention("can we show guests faces?"), brand: id }, opts);
    expect(asked).toMatchObject({ kind: "reply", text: expect.stringContaining("From the approved Brand:\n• Never show guests' faces.") });
    expect(asked.kind === "reply" && asked.text).toContain("(90% confidence) [src: slack:acme.slack.com/archives/C1/p1764000000000100]");
    const why = await handleMessage(service, { ...mention("why no guests faces?"), brand: id }, opts);
    expect(why.kind === "reply" && why.text).toContain("*Confidence:* 90%");
    expect(why.kind === "reply" && why.text).toContain("• slack: acme.slack.com/archives/C1/p1764000000000100");
  });

  it("a taste statement still becomes a Proposal for Change review", async () => {
    const service = testService(store, curatorLlm({ rules: [{ text: "Never show neon signage.", path: "identity/imagery.md" }] }));
    const result = await handleMessage(service, mention("Do not use neon in any visual."), opts);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    expect(result.proposal.status).toBe("pending");
    expect(result.proposal.rules[0].text).toBe("Never show neon signage.");
  });
});
