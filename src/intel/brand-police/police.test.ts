import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { FakeLlm } from "@/intel/llm";
import { JUDGE_TASK, police, toPoliceInput } from "@/intel/brand-police";

const BRAND = "arbio";
const POST = "New in Kreuzberg: twelve apartments, fully managed.\n\nOwners earn more, guests feel at home. Calm, simple, done for you.";

let store: InMemoryBrandStore;
const judged = (score: number, issues: unknown[] = []) => new FakeLlm({ [JUDGE_TASK]: { score, issues } });

beforeEach(async () => {
  store = new InMemoryBrandStore();
  await seedFromDir(store, BRAND, "tests/fixtures/brands/arbio");
});

describe("brand-police, text path", () => {
  it("gives an on-brand LinkedIn post a passing Verdict with score and issues", async () => {
    const v = await police(store, judged(88), BRAND, { kind: "linkedin", content: { type: "text", text: POST }, client: "claude-desktop" });
    expect(v).toEqual({ score: 88, verdict: "pass", issues: [] });
  });

  it("fails a banned word, citing the exact Rule, File path, Source and a fix", async () => {
    const v = await police(store, judged(90), BRAND, { kind: "linkedin", content: POST.replace("fully managed", "a cheap deal") });
    expect(v.verdict).toBe("fail");
    expect(v.score).toBeLessThan(60);
    const issue = v.issues.find((i) => i.severity === "hard" && i.fix.includes("cheap"));
    expect(issue).toMatchObject({
      rule: 'Banned words: "cheap", "deal", "hustle"',
      path: "voice/tone.md",
      source: "[src: brandbook:Arbio voice v2]",
      severity: "hard",
    });
    expect(v.issues.some((i) => i.fix.includes('"deal"'))).toBe(true);
  });

  it('fails "!!", citing the punctuation Rule and its Source', async () => {
    const v = await police(store, judged(90), BRAND, { kind: "linkedin", content: `${POST} Book now!!` });
    expect(v.verdict).toBe("fail");
    expect(v.issues).toContainEqual(
      expect.objectContaining({
        rule: 'Never use "!!" or more than one exclamation mark',
        path: "voice/tone.md",
        source: "[src: human:head of brand]",
        severity: "hard",
        fix: expect.stringMatching(/\S/),
      }),
    );
  });

  it("fails a Title Case headline under the sentence-case Rule, with the rewritten line as fix", async () => {
    const v = await police(store, judged(90), BRAND, { kind: "linkedin", content: `Discover Your Perfect Kreuzberg Apartment\n\n${POST}` });
    const issue = v.issues.find((i) => i.rule.startsWith("Sentence case"));
    expect(v.verdict).toBe("fail");
    expect(issue?.fix).toContain('"Discover your perfect kreuzberg apartment"');
  });

  it.each([
    [85, "pass"],
    [80, "pass"],
    [70, "needs_human"],
    [60, "needs_human"],
    [40, "fail"],
  ])("maps judge score %i to %s", async (score, verdict) => {
    const v = await police(store, judged(score), BRAND, { kind: "linkedin", content: POST });
    expect(v).toMatchObject({ score, verdict });
  });

  it("changes the Verdict for the same content when a Rule is added", async () => {
    const content = `${POST} Luxury living in the heart of Berlin.`;
    expect((await police(store, judged(86), BRAND, { kind: "linkedin", content })).verdict).toBe("pass");

    const tone = (await store.readFile(BRAND, "voice/tone.md"))!;
    await store.writeFile({
      brand: BRAND,
      path: "voice/tone.md",
      content: `${tone.content.trimEnd()}\n- Never say "luxury"; we are warm, not posh [src: slack:#brand 2026-11-29 Costas]\n`,
      source: "proposal:p1",
      author: "curator",
    });

    const after = await police(store, judged(86), BRAND, { kind: "linkedin", content });
    expect(after.verdict).toBe("fail");
    expect(after.issues).toContainEqual(
      expect.objectContaining({ path: "voice/tone.md", source: "[src: slack:#brand 2026-11-29 Costas]", severity: "hard" }),
    );
  });

  it("applies channel-scoped Rules only to that channel", async () => {
    await store.writeFile({
      brand: BRAND,
      path: "voice/vocabulary.md",
      content: "---\nhow_to_use: x\nconfidence: 0.8\nupdated: 2026-11-29\n---\n- LinkedIn posts at most 10 words [src: human:head of brand]\n",
      source: "test",
      author: "test",
    });
    expect((await police(store, judged(90), BRAND, { kind: "linkedin", content: POST })).verdict).toBe("fail");
    expect((await police(store, judged(90), BRAND, { kind: "instagram", content: POST })).verdict).toBe("pass");
  });

  it("returns the judge's soft issues tied to a real Rule and drops uncited ones", async () => {
    const llm = judged(72, [
      { rule_id: "R1", problem: "a bit stiff", fix: "Open with the apartments, not the company." },
      { rule_id: "R999", problem: "made up", fix: "ignore me" },
    ]);
    const v = await police(store, llm, BRAND, { kind: "linkedin", content: POST });
    expect(v.verdict).toBe("needs_human");
    expect(v.issues).toHaveLength(1);
    expect(v.issues[0]).toMatchObject({ severity: "soft", fix: "Open with the apartments, not the company." });
    expect(v.issues[0].path).toMatch(/\.md$/);
    expect(v.issues[0].source).toMatch(/^\[src: /);
  });

  it("logs every call in the Retrieval log with its score", async () => {
    await police(store, judged(88), BRAND, { kind: "linkedin", content: POST, client: "claude-desktop" });
    await police(store, judged(88), BRAND, { kind: "linkedin", content: `${POST}!!` });
    const events = await store.events(BRAND);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ tool: "brand_police", client: "claude-desktop", score: 88 });
    expect(events[0].resultSummary).toMatch(/pass/);
    expect(events[1]).toMatchObject({ tool: "brand_police", score: expect.any(Number) });
    expect(events[1].resultSummary).toMatch(/fail/);
  });

  it("maps flat MCP arguments to a police input", () => {
    expect(toPoliceInput({ kind: "linkedin", text: "hi" }, "claude")).toEqual({
      kind: "linkedin",
      content: { type: "text", text: "hi" },
      client: "claude",
    });
    expect(() => toPoliceInput({ kind: "linkedin", text: "a", url: "https://x" })).toThrow();
    expect(() => toPoliceInput({ kind: "linkedin" })).toThrow();
  });
});
