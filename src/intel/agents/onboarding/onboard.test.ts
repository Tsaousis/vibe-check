import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InMemoryBrandStore } from "@/intel/brand-store";
import { fixtureFetcher } from "@/intel/connectors";
import { FakeLlm } from "@/intel/llm";
import { extractRules, parseFile } from "@/intel/markdown";
import type { OnboardEvent } from "@/intel/types";
import { answerConflict, readConflicts, runOnboarding, brandIdFromUrl, filterSocialUrls } from "@/intel/agents/onboarding";

const llmFixture = JSON.parse(readFileSync("tests/fixtures/onboarding/qontext-llm.json", "utf8"));
const fetcher = fixtureFetcher("tests/fixtures/websites/qontext");
const now = () => new Date("2026-11-28T12:00:00Z");

async function onboardQontext(llm = new FakeLlm(llmFixture)) {
  const store = new InMemoryBrandStore();
  const run = await runOnboarding({ store, llm, fetcher, now }, "https://qontext.ai", { maxImages: 2 });
  return { store, llm, ...run };
}

const markdownFiles = (files: string[]) => files.filter((f) => f.endsWith(".md") && f !== "conflicts.md");

describe("onboarding agent (recorded website, fake Gemini)", () => {
  it("only reads explicitly selected public channels", () => {
    const urls = [
      "https://www.instagram.com/qontext",
      "https://www.linkedin.com/company/qontext",
      "https://youtube.com/@qontext",
    ];
    expect(filterSocialUrls(urls, [])).toEqual([]);
    expect(filterSocialUrls(urls, ["linkedin"])).toEqual(["https://www.linkedin.com/company/qontext"]);
  });

  it("turns the website into at least six sourced Brand home Files", async () => {
    const { store, brand, files } = await onboardQontext();
    expect(brand).toBe("qontext");
    const md = markdownFiles(files);
    expect(md.length).toBeGreaterThanOrEqual(6);
    const sourced: string[] = [];
    for (const p of md) if (extractRules(parseFile((await store.readFile(brand, p))!.content).body).length) sourced.push(p);
    expect(sourced.length).toBeGreaterThanOrEqual(6);
    expect(md).toEqual(expect.arrayContaining(["README.md", "identity/colors.md", "identity/typography.md", "identity/logo.md", "voice/tone.md", "direction/now.md"]));
    expect(await store.listFiles(brand)).toEqual(expect.arrayContaining(files));

    for (const path of md) {
      const content = (await store.readFile(brand, path))!.content;
      const { frontmatter, body } = parseFile(content);
      expect(frontmatter, path).toMatchObject({ how_to_use: expect.any(String), confidence: expect.any(Number), updated: "2026-11-28" });
      const bullets = body.split("\n").filter((l) => /^\s*[-*]\s/.test(l));
      if (!bullets.length) expect(frontmatter.confidence, `${path} has no Rules, so low Confidence`).toBeLessThanOrEqual(0.2);
      for (const b of bullets) expect(b, path).toMatch(/\[src: [a-z]+:[^\]]+\]\s*$/);
      expect(extractRules(body).length, path).toBe(bullets.length);
    }
  });

  it("only keeps colours, fonts and Sources the site actually has", async () => {
    const { store, brand } = await onboardQontext();
    const colors = (await store.readFile(brand, "identity/colors.md"))!.content;
    expect(colors).toContain("#0099FF");
    expect(colors).toContain("#000000");
    expect(colors).not.toContain("#FF00AA");
    const type = (await store.readFile(brand, "identity/typography.md"))!.content;
    expect(type).toContain("Inter");
    expect(type).toContain("Fragment Mono");
    expect(type).not.toContain("Helvetica");
    const logo = (await store.readFile(brand, "identity/logo.md"))!.content;
    expect(logo).not.toContain("drop shadow");
    expect(logo).toContain("assets/logo.svg");
  });

  it("saves the website Assets with original URL, date and hash", async () => {
    const { store, brand } = await onboardQontext();
    const logo = await store.readAsset(brand, "assets/logo.svg");
    expect(logo?.asset).toMatchObject({ mime: "image/svg+xml", fetchedAt: now().toISOString(), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const sources = JSON.parse((await store.readFile(brand, "sources.json"))!.content);
    expect(sources.assets.length).toBeGreaterThanOrEqual(3);
    expect(sources.skipped).toEqual(expect.arrayContaining([expect.objectContaining({ url: expect.stringContaining("linkedin.com") })]));
  });

  it("streams progress in order: reading, found (swatches, fonts, logo), files, questions, done", async () => {
    const { events } = await onboardQontext();
    const rank: Record<OnboardEvent["type"], number> = { reading: 0, found: 0, skipped: 0, file: 1, question: 2, done: 3 };
    const ranks = events.map((e) => rank[e.type]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(events[0]).toMatchObject({ type: "reading", url: "https://qontext.ai/" });
    expect(events.at(-1)?.type).toBe("done");
    const found = events.flatMap((e) => (e.type === "found" ? [`${e.what}:${e.value}`] : []));
    expect(found).toEqual(expect.arrayContaining(["swatch:#0099FF", "font:Inter", "logo:assets/logo.svg"]));
    expect(events).toContainEqual(expect.objectContaining({ type: "skipped", reason: expect.stringMatching(/robots/) }));
  });

  it("asks at most three questions, each backed by real Sources", async () => {
    const { events, store, brand } = await onboardQontext();
    const questions = events.filter((e) => e.type === "question");
    expect(questions.length).toBe(3);
    for (const q of questions) {
      if (q.type !== "question") continue;
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.sources.every((s) => s.kind === "web" || s.kind === "css")).toBe(true);
    }
    expect(questions.map((q) => (q.type === "question" ? q.question : ""))).not.toContain("Should posts use emoji?");
    expect((await readConflicts(store, brand)).every((c) => c.status === "open")).toBe(true);
  });

  it("writes the answered Rule as a new File Version with a human Source and closes the Conflict", async () => {
    const { store, brand } = await onboardQontext();
    const [first] = await readConflicts(store, brand);
    const before = await store.history(brand, first.path);
    const res = await answerConflict({ store, now }, { brand, id: first.id, answer: first.options[0].label, by: "costas" });
    expect(res.path).toBe(first.path);
    expect((await store.history(brand, first.path)).length).toBe(before.length + 1);
    const content = (await store.readFile(brand, first.path))!.content;
    const rule = extractRules(parseFile(content).body).find((r) => r.text.includes(first.options[0].rule.replace(/\.$/, "")));
    expect(rule?.sources).toContainEqual({ kind: "human", detail: "costas" });
    expect((await readConflicts(store, brand)).find((c) => c.id === first.id)?.status).toBe("resolved");
    await expect(answerConflict({ store }, { brand, id: first.id, answer: "1" })).rejects.toThrow(/already resolved/);
  });

  it("still produces sourced Files from the CSS alone when the model returns nothing usable", async () => {
    const empty = new FakeLlm({ "onboarding.identity": {}, "onboarding.voice": {}, "onboarding.direction": {}, "onboarding.conflicts": {} });
    const { store, brand, files } = await onboardQontext(empty);
    expect(markdownFiles(files).length).toBeGreaterThanOrEqual(6);
    expect((await store.readFile(brand, "identity/colors.md"))!.content).toMatch(/#0099FF.*\[src: css:qontext\.ai\]/);
    expect(files).not.toContain("conflicts.md");
  });

  it("derives the Brand id from the URL", () => {
    expect(brandIdFromUrl("https://www.qontext.ai/about")).toBe("qontext");
    expect(brandIdFromUrl("arbio.com")).toBe("arbio");
  });
});
