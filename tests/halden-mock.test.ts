import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseRules } from "@/domain";
import type { OnboardEvent } from "@/brand-service/types";
import { onboardFigma } from "@/brand-service/figma";
import { brandbookPdfConnector } from "@/connectors/brandbook-pdf";
import { fetchFigmaLibrary } from "@/connectors/figma";
import { loadFigmaRecording, replayFigmaFetch } from "@/connectors/figma-recording";
import { testService, testStore, uniqueBrand } from "./helpers";

// fixtures/mock/halden/ is the synthetic Halden Brand (scripts/mock/generate_halden.py).
const ROOT = path.resolve("fixtures/mock/halden");
const store = testStore();
const service = testService(store);
afterAll(() => store.close());

const rec = await loadFigmaRecording("halden-library", path.join(ROOT, "figma"));
const FIGMA_URL = `https://www.figma.com/design/${rec.fileKey}/Halden-Brand-Library`;
const readJson = async (p: string) => JSON.parse(await readFile(path.join(ROOT, p), "utf8"));

async function pdf(name: string) {
  const data = new Uint8Array(await readFile(path.join(ROOT, "brand-folder", name)));
  return { name, data, sources: await brandbookPdfConnector.fetch({ brand: "halden", target: name, options: { data, name } }, () => {}) };
}

async function drain(events: AsyncIterable<OnboardEvent>): Promise<OnboardEvent[]> {
  const out: OnboardEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

describe("Halden mock sources", () => {
  it("the brand-book PDF connector reads both brand-folder PDFs page by page", async () => {
    const book = await pdf("Halden-Brand-Guidelines.pdf");
    expect(book.sources).toHaveLength(10);
    expect(book.sources[4].url).toBe("Halden-Brand-Guidelines.pdf#p5");
    expect(book.sources[4].text).toContain("#C2673E");
    expect(book.sources[5].text).toMatch(/Cormorant Garamond[\s\S]*Karla/);
    expect(book.sources[2].text).toMatch(/clear space/i);
    const playbook = await pdf("Halden-Social-Playbook.pdf");
    expect(playbook.sources).toHaveLength(6);
    expect(playbook.sources[2].text).toMatch(/Meet the maker/);
  });

  it("the Figma recording replays through the real connector, with Ember deliberately off-palette", async () => {
    const lib = await fetchFigmaLibrary(rec.fileKey, { token: "t", fetch: replayFigmaFetch(rec) });
    expect(lib.colors.map((c) => c.name)).toContain("Accent/Ember");
    expect(lib.colors.find((c) => c.name === "Accent/Ember")!.hex).toBe("#B5552F");
    expect(lib.texts.map((t) => t.fontFamily)).toEqual(expect.arrayContaining(["Cormorant Garamond", "Karla"]));
    expect(lib.logos).toHaveLength(3);
    expect(lib.skipped).toEqual([]);
  });

  it("onboards offline from the brand book and Figma, leaving the Ember Conflict visible in identity/colors.md", async () => {
    const brand = uniqueBrand("halden");
    const { name, data } = await pdf("Halden-Brand-Guidelines.pdf");
    const book = await drain(service.importBrandbook(brand, { pdf: { name, data } }));
    expect(book.filter((e) => e.type === "error")).toEqual([]);
    const figma = await drain(onboardFigma({ store, fetch: replayFigmaFetch(rec) }, brand, FIGMA_URL, { token: "t" }));
    expect(figma.filter((e) => e.type === "error")).toEqual([]);

    const colors = (await store.readFile(brand, "identity/colors.md"))!.content;
    const rules = parseRules(colors, "identity/colors.md");
    const kinds = (hex: string) => rules.filter((r) => r.text.includes(hex)).flatMap((r) => r.sources.map((s) => s.kind));
    expect(kinds("#C2673E")).toContain("brandbook");
    expect(new Set(kinds("#B5552F"))).toEqual(new Set(["figma"]));
    expect((await store.readFile(brand, "identity/typography.md"))!.content).toContain("Karla");
    expect((await store.listAssets(brand)).map((a) => a.path)).toEqual(
      expect.arrayContaining(["assets/brandbook/Halden-Brand-Guidelines.pdf", "assets/logo/figma-logo-primary.svg"]),
    );
  });

  it("Notion and Canva fixtures parse and carry their deliberate Conflicts", async () => {
    const query = await readJson("notion/api/databases/campaigns-query.json");
    expect(query.object).toBe("list");
    expect(query.results.map((r: { properties: { Name: { title: { plain_text: string }[] } } }) => r.properties.Name.title[0].plain_text)).toContain("The Long Table");
    expect(await readFile(path.join(ROOT, "notion/export/Brand voice.md"), "utf8")).toMatch(/Never use emoji/);
    expect((await readJson("canva/api/designs.json")).items).toHaveLength(4);
    expect((await readJson("canva/brand-kit.json")).fonts.body.family).toBe("Work Sans");
    const pngs = (await readdir(path.join(ROOT, "canva/exports"))).filter((f) => f.endsWith(".png"));
    expect(pngs).toHaveLength(4);
    for (const f of pngs) expect((await stat(path.join(ROOT, "canva/exports", f))).size).toBeLessThan(100_000);
  });
});
