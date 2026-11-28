import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { FixtureTavily } from "@/intel/connectors/tavily";
import { FakeLlm } from "@/intel/llm";
import { listReferences, parseReference, proposeReference, scoutReferences, type Reference } from "@/intel/agents/reference-scout";

const NOW = new Date("2026-11-28T12:00:00Z");

async function arbio() {
  const store = new InMemoryBrandStore();
  await seedFromDir(store, "arbio", "tests/fixtures/brands/arbio");
  return store;
}

const film: Reference = {
  name: "Wes Anderson films",
  kind: "film",
  weight: 0.9,
  scope: ["tiktok.hook"],
  borrow: ["symmetrical opening shot"],
  avoid: ["pastel overload"],
};

async function scoutFixtures() {
  const llm = new FakeLlm(JSON.parse(await readFile("src/intel/agents/reference-scout/fixtures/arbio-scout.llm.json", "utf8")));
  const tavily = await FixtureTavily.fromFile("src/intel/connectors/tavily/fixtures/arbio-references.json");
  return { llm, tavily };
}

async function accept(store: InMemoryBrandStore, brand: string, changes: { path: string; content: string | null }[]) {
  for (const c of changes) await store.writeFile({ brand, path: c.path, content: c.content, source: "proposal:test", author: "head of brand" });
}

describe("References", () => {
  it("reads References as Files with kind, weight, scope, borrow and avoid", async () => {
    const refs = await listReferences(await arbio(), "arbio");
    expect(refs).toEqual([
      expect.objectContaining({
        path: "references/aesop.md",
        name: "Aesop",
        kind: "brand",
        weight: 0.6,
        scope: ["visual.palette", "copy.tone"],
        borrow: ["quiet, literate copy; generous white space"],
        avoid: ["dark apothecary palette"],
        link: "https://www.aesop.com",
      }),
    ]);
  });

  it("adding a Reference is a pending Proposal; Yes makes it a sourced File", async () => {
    const store = await arbio();
    const p = await proposeReference(store, { brand: "arbio", reference: film, source: { kind: "human", detail: "head of brand" }, input: "Add Wes Anderson for TikTok hooks", now: NOW });
    expect(p).toMatchObject({ brand: "arbio", trigger: "reference", status: "pending" });
    expect(p.changes).toHaveLength(1);
    expect(await store.readFile("arbio", p.changes[0].path)).toBeNull();

    await accept(store, "arbio", p.changes);
    const stored = (await listReferences(store, "arbio")).find((r) => r.name === film.name)!;
    expect(stored).toMatchObject({ kind: "film", weight: 0.9, scope: ["tiktok.hook"], borrow: film.borrow, avoid: film.avoid });
    expect(stored.source).toBeTruthy();
  });

  it("changing an existing Reference proposes a new Version of the same File", async () => {
    const store = await arbio();
    const [aesop] = await listReferences(store, "arbio");
    const p = await proposeReference(store, { brand: "arbio", reference: { ...aesop, weight: 0.3 }, source: { kind: "human", detail: "head of brand" }, input: "Less Aesop", now: NOW });
    expect(p.changes[0].path).toBe("references/aesop.md");
    expect(p.summary).toMatch(/^Update/);
    await accept(store, "arbio", p.changes);
    expect(await store.history("arbio", "references/aesop.md")).toHaveLength(2);
    expect(parseReference((await store.readFile("arbio", "references/aesop.md"))!.content).weight).toBe(0.3);
  });

  it("rejects References outside the bounds", async () => {
    const store = await arbio();
    const bad = (r: Partial<Reference>) => proposeReference(store, { brand: "arbio", reference: { ...film, ...r }, source: { kind: "human", detail: "x" }, input: "" });
    await expect(bad({ weight: 1.5 })).rejects.toThrow(/weight/);
    await expect(bad({ kind: "podcast" as Reference["kind"] })).rejects.toThrow(/kind/);
    await expect(bad({ scope: [] })).rejects.toThrow(/scope/);
    await expect(bad({ borrow: [] })).rejects.toThrow(/borrow/);
  });
});

describe("scoutReferences", () => {
  it("suggests new, grounded References as pending Proposals without writing", async () => {
    const store = await arbio();
    const before = await store.listFiles("arbio");
    const { llm, tavily } = await scoutFixtures();
    const res = await scoutReferences({ store, llm, tavily, brand: "arbio", now: () => NOW });

    expect(res.category).toBeTruthy();
    expect(tavily.calls.map((c) => c.query)).toEqual(res.queries);
    expect(res.suggestions.map((s) => s.reference.name)).toEqual(["Ace Hotel", "Kinfolk"]);
    const urls = new Set(["https://acehotel.com/about", "https://www.aesop.com/about", "https://www.sonder.com/brand", "https://www.kinfolk.com/"]);
    for (const s of res.suggestions) {
      expect(s.evidence.length).toBeGreaterThan(0);
      expect(s.evidence.every((e) => urls.has(e.url))).toBe(true);
      expect(s.reference.weight).toBeGreaterThanOrEqual(0);
      expect(s.reference.weight).toBeLessThanOrEqual(1);
      expect(s.proposal).toMatchObject({ trigger: "reference", status: "pending", source: { kind: "web" } });
      expect(s.proposal.changes[0].path).toMatch(/^references\/.+\.md$/);
    }
    expect(await store.listFiles("arbio")).toEqual(before);

    await accept(store, "arbio", res.suggestions.flatMap((s) => s.proposal.changes));
    expect((await listReferences(store, "arbio")).map((r) => r.name).sort()).toEqual(["Ace Hotel", "Aesop", "Kinfolk"]);
  });

  it("skips failing searches and returns nothing when no evidence was found", async () => {
    const store = await arbio();
    const { llm } = await scoutFixtures();
    const down = new FixtureTavily({
      "top hospitality brands with a strong visual identity": new Error("blocked"),
      "slow living magazines and brands with calm photography": new Error("blocked"),
    });
    const res = await scoutReferences({ store, llm, tavily: down, brand: "arbio" });
    expect(res.suggestions).toEqual([]);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped[0].reason).toMatch(/blocked/);
  });
});
