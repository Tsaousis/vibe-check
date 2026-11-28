import { readFile } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import type { OnboardEvent } from "@/brand-service/types";
import { parseRules } from "@/domain";
import { assetPathFor, cleanExtraction, importBrandbook, renderBrandbookFiles, stripJsonFences } from "@/brand-service/import-brandbook";
import { brandbookPdfConnector } from "@/connectors/brandbook-pdf";
import { createBrandStore } from "@/brand-store";
import { DEMO_BRANDS, resetDemo } from "@/lib/demo-reset";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());

const PDF = path.resolve("fixtures/brandbooks/make-brand-guidelines.pdf");

async function drain(events: AsyncIterable<OnboardEvent>): Promise<OnboardEvent[]> {
  const out: OnboardEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

function brandbookRulesOk(content: string, file: string) {
  const rules = parseRules(content, file);
  expect(rules.length).toBeGreaterThan(0);
  for (const r of rules) expect(r.sources.map((s) => s.kind)).toContain("brandbook");
}

describe("brand-book import", () => {
  it("importing brand.telli.com yields identity and voice Files tagged with brandbook Sources", async () => {
    const brand = uniqueBrand("telli");
    const events = await drain(service.importBrandbook(brand, { url: "https://brand.telli.com" }));
    expect(events.filter((e) => e.type === "error")).toEqual([]);
    const paths = (await store.listFiles(brand)).map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["README.md", "identity/colors.md", "identity/typography.md", "identity/logo.md", "voice/tone.md", "voice/values.md"]));

    const colors = (await store.readFile(brand, "identity/colors.md"))!;
    expect(colors.frontmatter.confidence).toBe("high");
    expect(colors.content).toContain("| Hero blue | #004FE1 |");
    expect(colors.content).toContain("[src: brandbook:brand.telli.com/colors]");
    const typography = (await store.readFile(brand, "identity/typography.md"))!.content;
    expect(typography).toMatch(/Diatype/);
    expect(typography).toMatch(/Tiempos/);
    for (const p of ["identity/colors.md", "identity/logo.md", "voice/tone.md"]) brandbookRulesOk((await store.readFile(brand, p))!.content, p);

    const assets = await store.listAssets(brand);
    expect(assets.map((a) => a.path)).toContain("assets/logo/telli-logo-dark.svg");
    expect(assets.find((a) => a.path === "assets/logo/telli-logo-dark.svg")?.originalUrl).toMatch(/^https:\/\/brand\.telli\.com\//);

    const again = await drain(service.importBrandbook(brand, { url: "https://brand.telli.com" }));
    expect(again.at(-1)).toEqual({ type: "done", brand, files: [] });
  });

  it("uploading a brand PDF produces one RawSource per page and Files", async () => {
    const data = new Uint8Array(await readFile(PDF));
    const sources = await brandbookPdfConnector.fetch(
      { brand: "make", target: "make-brand-guidelines.pdf", options: { data, name: "make-brand-guidelines.pdf" } },
      () => {},
    );
    expect(sources).toHaveLength(11);
    await expect(brandbookPdfConnector.fetch({ brand: "make", target: PDF }, () => {})).rejects.toThrow(/http\(s\) URL/);
    expect(sources.every((s) => s.kind === "pdf")).toBe(true);
    expect(sources[2].url).toBe("make-brand-guidelines.pdf#p3");
    expect(sources[2].text).toMatch(/clear ?space/i);

    const brand = uniqueBrand("make");
    await expect(drain(service.importBrandbook(brand, { pdf: PDF }))).rejects.toThrow(/http\(s\) URL/);
    const events = await drain(service.importBrandbook(brand, { pdf: { name: "make-brand-guidelines.pdf", data } }));
    expect(events.filter((e) => e.type === "error")).toEqual([]);
    const logo = (await store.readFile(brand, "identity/logo.md"))!;
    expect(logo.frontmatter.confidence).toBe("high");
    expect(logo.content).toMatch(/\[src: brandbook:make-brand-guidelines\.pdf#p\d+\]/);
    brandbookRulesOk(logo.content, "identity/logo.md");
    expect((await store.listAssets(brand)).map((a) => a.path)).toContain("assets/brandbook/make-brand-guidelines.pdf");
  });
});

describe("demo reset", () => {
  it("restores exactly telli + Arbio, Qontext absent, no alcohol or faces Rule for Arbio", async () => {
    const database = `${inject("clickhouseDatabase")}_reset`;
    const assetsDir = mkdtempSync(path.join(tmpdir(), "vibe-reset-"));
    const dirty = createBrandStore({ clickhouse: { database }, assetsDir });
    await resetDemo({ clickhouse: { database }, assetsDir });
    await dirty.writeFile({ brand: "qontext", path: "README.md", content: "live", source: "t", author: "a" });
    await dirty.writeFile({ brand: "arbio", path: "voice/tone.md", content: "- No faces, no alcohol. [src: slack:#brand]", source: "t", author: "a" });
    await dirty.close();

    const result = await resetDemo({ clickhouse: { database }, assetsDir });
    expect(result.map((r) => r.brand)).toEqual([...DEMO_BRANDS]);
    const reset = createBrandStore({ clickhouse: { database }, assetsDir });
    try {
      expect((await reset.listBrands()).sort()).toEqual(["arbio", "telli"]);
      const ruleFiles = (await reset.listFiles("arbio")).filter((f) => !f.path.startsWith("exemplary/"));
      const tasteRules = [];
      for (const f of ruleFiles) {
        const file = (await reset.readFile("arbio", f.path))!;
        tasteRules.push(...parseRules(file.content, f.path).filter((r) => /alcohol|\bfaces?\b/i.test(r.text)));
      }
      expect(tasteRules).toEqual([]);
      const refs = (await reset.listFiles("arbio", { prefix: "references/" })).map((f) => f.path);
      expect(refs).toEqual(expect.arrayContaining(["references/airbnb.md", "references/citizenm.md", "references/hygge.md"]));
      expect((await reset.readFile("arbio", "voice/tone.md"))!.version).toBe(1);
      expect((await reset.readFile("telli", "identity/colors.md"))!.content).toContain("#004FE1");
      expect((await reset.readAsset("telli", "assets/logo/telli-logo-dark.svg"))?.meta.originalUrl).toMatch(/^https:\/\/brand\.telli\.com\//);
    } finally {
      await reset.close();
      const { dropDatabase } = await import("@/lib/migrate");
      const { clickhouseConfig } = await import("@/lib/env");
      await dropDatabase(clickhouseConfig({ database }));
    }
  });
});

describe("brand-book import helpers", () => {
  it("gives same-named Assets from different URLs distinct paths", () => {
    const taken = new Set<string>();
    const dark = assetPathFor("https://b.example/dark/logo.svg", taken);
    const light = assetPathFor("https://b.example/light/logo.svg", taken);
    expect(dark).toBe("assets/logo/logo.svg");
    expect(light).toMatch(/^assets\/logo\/logo-[0-9a-f]{8}\.svg$/);
  });
});

describe("brand-book extraction parsing", () => {
  it("strips a ```json fence around the model's JSON", () => {
    expect(JSON.parse(stripJsonFences('```json\n{"name":"telli"}\n```'))).toEqual({ name: "telli" });
    expect(JSON.parse(stripJsonFences('{"name":"telli"}'))).toEqual({ name: "telli" });
  });
});

describe("brand-book rendering", () => {
  const page = "b.example/colors";
  const x = {
    name: "B",
    summary: "s",
    oneLine: { text: "", page: "" },
    colors: [{ name: "Ink | dark", hex: "#FFF", role: "text | icons", page }],
    typefaces: [],
    rules: [],
  };
  const meta = (p: string, contentType: string) => ({ path: p, contentType });

  it("escapes | in the colours table and embeds PNG/WebP logos too", () => {
    const files = renderBrandbookFiles(x, [meta("assets/logo/mark.svg", "image/svg+xml"), meta("assets/logo/favicon.png", "image/png")], "2026-11-29");
    expect(files["identity/colors.md"]).toContain("| Ink \\| dark | #FFF | text \\| icons [src: brandbook:b.example/colors] |");
    expect(files["identity/logo.md"]).toContain("![mark](assets/logo/mark.svg)");
    expect(files["identity/logo.md"]).toContain("![favicon](assets/logo/favicon.png)");
  });

  it("keeps 3-digit hex codes that appear in the brand book", () => {
    const pages = [{ brand: "b", kind: "brandbook" as const, url: "https://b.example/colors", fetched_at: "", text: "Ink is #fff on dark.", assets: [] }];
    const clean = cleanExtraction({ ...x, colors: [{ ...x.colors[0], hex: "#fff" }, { name: "Made up", hex: "#ABC", role: "r", page }] }, pages, [page]);
    expect(clean.colors.map((c) => c.hex)).toEqual(["#FFF", undefined]);
  });
});

describe("brand-book image checks", () => {
  it("skips an image URL whose response is not the image type its extension promises", async () => {
    const brand = uniqueBrand("bb");
    const http = async (url: string) =>
      url === "https://b.example/"
        ? { url, status: 200, contentType: "text/html", body: Buffer.from('<html><title>B</title><body><p>Ink is #fff.</p><img src="/logo.svg" alt="logo"></body></html>') }
        : url === "https://b.example/logo.svg"
          ? { url, status: 200, contentType: "application/json", body: Buffer.from('{"secret":true}') }
          : { url, status: 404, contentType: "text/plain", body: Buffer.alloc(0) };
    const llm = { generate: async () => '```json\n{"name":"B","summary":"s","oneLine":{"text":"","page":""},"colors":[],"typefaces":[],"rules":[]}\n```' };
    const events = await drain(importBrandbook({ store, llm: llm as never, http }, brand, { url: "https://b.example/" }));
    expect(events.filter((e) => e.type === "error").map((e) => (e as { message: string }).message)).toEqual([expect.stringMatching(/served as application\/json, expected image\/svg\+xml/)]);
    expect(await store.listAssets(brand)).toEqual([]);
    expect(events.at(-1)).toMatchObject({ type: "done" });
  });
});
