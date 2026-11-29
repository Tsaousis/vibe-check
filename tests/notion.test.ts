import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Llm } from "@/ai";
import { getConnector } from "@/connectors";
import {
  NOTION_VERSION,
  fetchNotionWorkspace,
  nodesToMarkdown,
  parseNotionTarget,
  richTextToMarkdown,
  splitNotionTargets,
  type NotionFetch,
} from "@/connectors/notion";
import { loadNotionRecording, notionRequestKey, replayNotionFetch, type NotionRecording } from "@/connectors/notion-recording";
import { importNotionWorkspace, onboardNotion } from "@/brand-service/notion";
import type { OnboardEvent } from "@/brand-service";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const rec: NotionRecording = await loadNotionRecording("halden");
const [VOICE_URL, DODONT_URL, CAMPAIGNS_URL] = rec.targets;
const VOICE_ID = "4a1d0001-c0de-4e57-a1de-000000000001";
const COLOUR_ID = "4a1d0005-c0de-4e57-a1de-000000000005";
const COLOUR_URL = `https://www.notion.so/halden/Colour-clay-${COLOUR_ID.replace(/-/g, "")}`;

function sourceKey(url: string) {
  const parsed = new URL(url);
  return `notion:${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}`;
}

function notionCompilerLlm(): Llm {
  return {
    async generate(request) {
      if (request.task === "onboarding.atoms") {
        return JSON.stringify({
          brand_name: "Halden",
          atoms: [
            {
              pillar: "expression",
              topic: "voice",
              kind: "rule",
              statement: "Use calm, tactile language.",
              entities: [],
              relationships: [],
              sources: [sourceKey(VOICE_URL)],
              confidence: 1,
              stability: "medium",
            },
            {
              pillar: "identity",
              topic: "colours",
              kind: "rule",
              statement: "Kiln White is the background colour.",
              value: "#F2EEE6",
              entities: ["Kiln White"],
              relationships: [],
              sources: [sourceKey(COLOUR_URL)],
              confidence: 1,
              stability: "medium",
            },
          ],
        });
      }
      if (request.task === "onboarding.verify") {
        const prompt = (Array.isArray(request.prompt) ? request.prompt : [{ text: request.prompt }])
          .map((part) => part.text ?? "")
          .join("\n");
        const ids = [...prompt.matchAll(/"id":\s*"([^"]+)"/g)].map((match) => match[1]);
        return JSON.stringify({ verdicts: ids.map((atom_id) => ({ atom_id, supported: true, reason: "Explicitly stated." })) });
      }
      if (request.task === "onboarding.resolve") return JSON.stringify({ groups: [] });
      throw new Error(`Unexpected task ${request.task}`);
    },
  };
}

const compilerLlm = notionCompilerLlm();
const service = testService(store, compilerLlm);

async function collect(events: AsyncIterable<OnboardEvent>): Promise<OnboardEvent[]> {
  const out: OnboardEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

/** Replay fetch that also records each request it served. */
function spyFetch(overrides: NotionRecording["responses"] = {}) {
  const calls: { url: string; headers: Record<string, string>; key: string }[] = [];
  const inner = replayNotionFetch(rec, overrides);
  const fetch: NotionFetch = (url, init) => {
    calls.push({ url, headers: init?.headers ?? {}, key: notionRequestKey(url, init) });
    return inner(url, init);
  };
  return { fetch, calls };
}

describe("Notion connector", () => {
  it("parses page and database URLs and bare ids, with or without dashes", () => {
    expect(parseNotionTarget(VOICE_URL)).toEqual({ id: VOICE_ID, hint: "auto" });
    expect(parseNotionTarget(DODONT_URL).id).toBe("4a1d0002-c0de-4e57-a1de-000000000002");
    expect(parseNotionTarget(CAMPAIGNS_URL)).toEqual({ id: "4a1d0003-c0de-4e57-a1de-000000000003", hint: "database" });
    expect(parseNotionTarget(VOICE_ID.replace(/-/g, "")).id).toBe(VOICE_ID);
    expect(parseNotionTarget(VOICE_ID).id).toBe(VOICE_ID);
    expect(parseNotionTarget(`https://halden.notion.site/Brand-voice-${VOICE_ID.replace(/-/g, "")}`).id).toBe(VOICE_ID);
    expect(() => parseNotionTarget("https://www.notion.so/halden/Brand-voice")).toThrow(/Not a Notion/);
    expect(splitNotionTargets(`${VOICE_URL}  ${DODONT_URL}\n`)).toEqual([VOICE_URL, DODONT_URL]);
  });

  it("sends either token kind as Bearer with the Notion-Version header, and needs NOTION_TOKEN", async () => {
    const { fetch, calls } = spyFetch();
    await fetchNotionWorkspace([VOICE_URL], { token: "secret_internal", fetch, maxPages: 1 });
    expect(calls[0].url).toBe(`https://api.notion.com/v1/pages/${VOICE_ID}`);
    expect(calls[0].headers).toMatchObject({ authorization: "Bearer secret_internal", "notion-version": "2026-03-11" });
    expect(NOTION_VERSION).toBe("2026-03-11");
    vi.stubEnv("NOTION_TOKEN", " ntn_personal_access_token\n");
    await fetchNotionWorkspace([VOICE_URL], { fetch, maxPages: 1 });
    expect(calls.at(-1)!.headers.authorization).toBe("Bearer ntn_personal_access_token");
    vi.stubEnv("NOTION_TOKEN", "");
    await expect(fetchNotionWorkspace([VOICE_URL], { fetch })).rejects.toThrow(/NOTION_TOKEN/);
  });

  it("follows block and database pagination, child pages and database rows", async () => {
    const { fetch, calls } = spyFetch();
    const ws = await fetchNotionWorkspace(rec.targets, { token: "t", fetch });
    expect(ws.skipped).toEqual([]);
    expect(ws.pages.map((p) => p.title)).toEqual(["Brand voice", "Do and don't", "Winter Kiln Opening", "Ash Glaze Series", "Repair Days", "Colour & clay"]);
    expect(calls.filter((c) => c.key.startsWith(`GET /v1/blocks/${VOICE_ID}/children`))).toHaveLength(2);
    expect(calls.filter((c) => c.key.startsWith("POST /v1/data_sources/"))).toHaveLength(2);
    expect(ws.databases).toEqual([expect.objectContaining({ title: "Campaigns", rows: 3 })]);
    const row = ws.pages.find((p) => p.title === "Repair Days")!;
    expect(row.database?.title).toBe("Campaigns");
    expect(row.properties).toContainEqual({ name: "Launch", value: "2026-10-10 to 2026-10-12" });
    expect(row.properties).toContainEqual({ name: "Channel", value: "In-store" });
  });

  it("bounds pages, blocks and depth and reports what it skipped", async () => {
    const { fetch } = spyFetch();
    const one = await fetchNotionWorkspace(rec.targets, { token: "t", fetch, maxPages: 1 });
    expect(one.pages.map((p) => p.title)).toEqual(["Brand voice"]);
    expect(one.skipped.join("\n")).toMatch(/page limit/);
    const short = await fetchNotionWorkspace([VOICE_URL], { token: "t", fetch, maxBlocksPerPage: 5, maxChildPageDepth: 0 });
    expect(short.pages[0].truncated).toBe(true);
    expect(short.skipped.join("\n")).toMatch(/rest of "Brand voice"/);
    const shallow = await fetchNotionWorkspace([VOICE_URL], { token: "t", fetch, maxChildPageDepth: 0 });
    expect(shallow.pages.map((p) => p.title)).toEqual(["Brand voice"]);
  });

  it("retries rate limits and surfaces pages that are not shared", async () => {
    let first = true;
    const { fetch } = spyFetch();
    const limited: NotionFetch = async (url, init) => {
      if (first) {
        first = false;
        return Response.json({ object: "error", status: 429, code: "rate_limited", message: "slow down" }, { status: 429, headers: { "retry-after": "1" } });
      }
      return fetch(url, init);
    };
    const sleep = vi.fn(async () => {});
    const ws = await fetchNotionWorkspace([VOICE_URL], { token: "t", fetch: limited, sleep, maxChildPageDepth: 0 });
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(ws.pages).toHaveLength(1);
    const missing = await fetchNotionWorkspace(["0".repeat(32)], { token: "t", fetch });
    expect(missing.pages).toEqual([]);
    expect(missing.skipped.join("\n")).toMatch(/share it via ••• > Connections/);
  });

  it("converts rich text and blocks to Markdown", async () => {
    const ann = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" };
    expect(
      richTextToMarkdown([
        { type: "text", plain_text: "Use ", annotations: ann, href: null },
        { type: "text", plain_text: "stoneware", annotations: { ...ann, bold: true }, href: null },
        { type: "text", plain_text: " glaze", annotations: { ...ann, code: true }, href: "https://halden.example/glaze" },
      ] as never),
    ).toBe("Use **stoneware** [`glaze`](https://halden.example/glaze)");
    const { fetch } = spyFetch();
    const ws = await fetchNotionWorkspace([VOICE_URL], { token: "t", fetch });
    const md = nodesToMarkdown(ws.pages[0].nodes);
    expect(md).toContain("# How Halden sounds");
    expect(md).toContain("- Write short, plain sentences. One idea per sentence.\n- Name the material: **stoneware**, **porcelain**, _ash glaze_.");
    expect(md).toContain('  - Say "pieces", not "products".');
    expect(md).toContain("| Say | Instead of |\n| --- | --- |\n| glaze | finish |");
    expect(md).toContain("![Ash glaze bowls in studio light](https://images.example.com/halden/ash-glaze-bowls.jpg)");
    expect(md).toMatch(/Colour & clay\]\(https:\/\/www\.notion\.so\//);
    const dodont = await fetchNotionWorkspace([DODONT_URL], { token: "t", fetch });
    expect(nodesToMarkdown(dodont.pages[0].nodes)).toContain("- [x] Show the maker's hand");
  });

  it("is registered and returns notion RawSources with image Assets", async () => {
    const connector = getConnector("notion")!;
    expect(connector.available).toBe(true);
    const sources = await connector.fetch({ brand: "halden", target: rec.targets.join(" "), options: { token: "t", fetch: replayNotionFetch(rec) } });
    expect(sources.every((s) => s.kind === "notion" && s.brand === "halden")).toBe(true);
    expect(sources.map((s) => s.text).join("\n")).toContain("# Brand voice");
    expect(sources.flatMap((s) => s.assets.map((a) => a.url))).toContain("https://images.example.com/halden/ash-glaze-bowls.jpg");
  });
});

describe("Notion import", () => {
  it("compiles Notion pages into sourced five-pillar Files", async () => {
    const brand = uniqueBrand("notion");
    const ws = await fetchNotionWorkspace(rec.targets, { token: "t", fetch: replayNotionFetch(rec) });
    const events = await collect(importNotionWorkspace({ store, llm: compilerLlm }, brand, ws, new Date("2026-11-29T12:00:00Z")));
    const paths = events.filter((event) => event.type === "file").map((event) => (event as { path: string }).path);
    expect(paths).toContain("expression/README.md");
    expect(paths).toContain("expression/voice.md");
    expect(paths).toContain("identity/README.md");
    expect(paths).toContain("identity/colors.md");
    expect(paths).toContain(".system/brand-graph.json");
    expect(await store.readFile(brand, "voice/tone.md")).toBeNull();

    const expression = (await store.readFile(brand, "expression/voice.md"))!;
    expect(expression.source).toBe("onboarding:brand-compiler");
    expect(expression.content).toContain("Use calm, tactile language.");
    expect(expression.content).toContain(`[src: ${sourceKey(VOICE_URL)}]`);

    const identity = (await store.readFile(brand, "identity/colors.md"))!.content;
    expect(identity).toContain("Kiln White is the background colour. `#F2EEE6`");
    expect(identity).toContain(`[src: ${sourceKey(COLOUR_URL)}]`);

    const graph = JSON.parse((await store.readFile(brand, ".system/brand-graph.json"))!.content);
    expect(graph.atoms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ pillar: "expression", sources: [sourceKey(VOICE_URL)] }),
        expect.objectContaining({ pillar: "identity", value: "#F2EEE6", sources: [sourceKey(COLOUR_URL)] }),
      ]),
    );
  });

  it("onboardNotion reports an error instead of throwing when nothing is readable", async () => {
    const events = await collect(
      onboardNotion({ store, llm: compilerLlm, fetch: replayNotionFetch(rec) }, uniqueBrand("notion"), "not a url", { token: "t" }),
    );
    expect(events.at(-1)).toMatchObject({ type: "error", source: "notion" });
  });

  it("brand-service onboard with only the Notion toggle replays recordings offline", async () => {
    const brand = uniqueBrand("notion");
    vi.stubEnv("NOTION_TOKEN", "");
    vi.stubEnv("VIBE_RECORDED_FIXTURES", "1");
    vi.stubGlobal("fetch", () => {
      throw new Error("network disabled in recorded mode");
    });
    const events = await collect(service.onboard(brand, "https://halden.example", { connectors: ["notion"], targets: { notion: rec.targets.join(" ") } }));
    expect(events.filter((e) => e.type === "file").map((e) => (e as { path: string }).path)).toContain("expression/README.md");
    expect((await store.listFiles(brand, { prefix: "expression/" })).length).toBe(2);
  });
});
