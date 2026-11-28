import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { BrandStore } from "@/brand-store";
import type { AssetMeta, BrandFile, BrandId, FileEntry, RetrievalEvent } from "@/domain";
import { parseFrontmatter } from "@/domain";
import {
  assetApiUrl,
  buildFallbackWallBrand,
  buildWallOutputMarkdown,
  extractWallBrandFromFiles,
  generateWallOutputs,
  loadWallData,
  parseSwatches,
  SHARED_WALL_BRIEF,
  WALL_OUTPUT_PATH,
} from "@/lib/wall";

/** Lightweight in-memory BrandStore implementation for deterministic unit testing of wall logic. */
function createMemoryBrandStore(): BrandStore {
  const files = new Map<string, BrandFile[]>();
  const assets = new Map<string, { data: Buffer; meta: AssetMeta }>();
  const events: RetrievalEvent[] = [];

  const fileKey = (brand: BrandId, p: string) => `${brand}:${p}`;
  const assetKey = (brand: BrandId, p: string) => `${brand}:${p}`;

  return {
    async listBrands() {
      const set = new Set<string>();
      for (const versions of files.values()) {
        const latest = versions[versions.length - 1];
        if (latest && !latest.deleted) set.add(latest.brand);
      }
      return [...set].sort();
    },
    async listFiles(brand, opts) {
      const out: FileEntry[] = [];
      for (const versions of files.values()) {
        const latest = versions[versions.length - 1];
        if (!latest || latest.brand !== brand || latest.deleted) continue;
        if (opts?.prefix && !latest.path.startsWith(opts.prefix)) continue;
        out.push({ path: latest.path, version: latest.version, ts: latest.ts, size: latest.content.length });
      }
      return out.sort((a, b) => a.path.localeCompare(b.path));
    },
    async readFile(brand, p, version) {
      const list = files.get(fileKey(brand, p)) ?? [];
      if (version !== undefined) return list.find((v) => v.version === version) ?? null;
      const latest = list[list.length - 1];
      return latest && !latest.deleted ? latest : null;
    },
    async writeFile(input) {
      const key = fileKey(input.brand, input.path);
      const list = files.get(key) ?? [];
      const version = list.length + 1;
      const record: BrandFile = {
        brand: input.brand,
        path: input.path,
        version,
        content: input.content,
        frontmatter: parseFrontmatter(input.content).frontmatter,
        source: input.source,
        author: input.author,
        deleted: Boolean(input.deleted),
        ts: new Date().toISOString(),
      };
      list.push(record);
      files.set(key, list);
      return record;
    },
    async deleteFile(brand, p, meta) {
      return this.writeFile({ brand, path: p, content: "", source: meta.source, author: meta.author, deleted: true });
    },
    async fileHistory(brand, p) {
      return [...(files.get(fileKey(brand, p)) ?? [])].reverse();
    },
    async grep() {
      return [];
    },
    async search() {
      return [];
    },
    async writeAsset(brand, p, data, meta) {
      const full: AssetMeta = { path: p, ...meta };
      assets.set(assetKey(brand, p), { data: Buffer.from(data), meta: full });
      return full;
    },
    async readAsset(brand, p) {
      return assets.get(assetKey(brand, p)) ?? null;
    },
    async listAssets(brand) {
      const out: AssetMeta[] = [];
      for (const [k, v] of assets.entries()) {
        if (k.startsWith(`${brand}:`)) out.push(v.meta);
      }
      return out;
    },
    async appendProposalEvent() {},
    async listProposals() {
      return [];
    },
    async getProposal() {
      return null;
    },
    async logEvent(ev) {
      events.push({ ...ev, ts: ev.ts ?? new Date().toISOString() });
    },
    async listEvents(brand, opts) {
      return events
        .filter((e) => e.brand === brand && (!opts?.tool || e.tool === opts.tool))
        .slice(0, opts?.limit ?? 100);
    },
    async close() {},
  };
}

async function seedFixtureIntoStore(store: BrandStore, brand: "arbio" | "telli") {
  const base = path.resolve(process.cwd(), "fixtures/brands", brand);
  const filePaths =
    brand === "arbio"
      ? [
          "README.md",
          "identity/colors.md",
          "identity/typography.md",
          "identity/logo.md",
          "identity/imagery.md",
          "voice/tone.md",
          "voice/values.md",
          "direction/now.md",
          "skills/arbio-tiktok/SKILL.md",
        ]
      : [
          "README.md",
          "identity/colors.md",
          "identity/typography.md",
          "identity/logo.md",
          "identity/imagery.md",
          "voice/tone.md",
          "voice/values.md",
        ];

  for (const rel of filePaths) {
    const content = await readFile(path.join(base, "files", rel), "utf8");
    await store.writeFile({ brand, path: rel, content, source: "seed", author: "fixture" });
  }

  const assetsMap: Record<string, string> = JSON.parse(await readFile(path.join(base, "assets.json"), "utf8"));
  for (const [assetPath, url] of Object.entries(assetsMap)) {
    await store.writeAsset(brand, assetPath, new Uint8Array([1, 2, 3]), { originalUrl: url });
  }
}

describe("Multi-brand wall (VIB-22)", () => {
  it("extracts real colour swatches and builds clean Asset API URLs", () => {
    const swatches = parseSwatches(`
| Name | Hex | Use |
| --- | --- | --- |
| Arbio Lime | #DDF299 | Brand accent [src: css:arbio.com] |
| Night | #121212 | Dark canvas [src: css:arbio.com] |
`);
    expect(swatches).toEqual([
      { name: "Arbio Lime", hex: "#DDF299", use: "Brand accent" },
      { name: "Night", hex: "#121212", use: "Dark canvas" },
    ]);
    expect(assetApiUrl("arbio", "assets/logo/arbio-wordmark.svg")).toBe("/api/brands/arbio/assets/logo/arbio-wordmark.svg");
    expect(assetApiUrl("telli", "assets/brandbook/illustration-hilltop-conversation.jpg.640.af9c614db060.webp")).toBe(
      "/api/brands/telli/assets/brandbook/illustration-hilltop-conversation.jpg.640.af9c614db060.webp",
    );
  });

  it("loads at least 3 visibly distinct Brands (telli, Arbio, Qontext) with distinct palettes, typography, pacing and passing Verdicts", async () => {
    const store = createMemoryBrandStore();
    await seedFixtureIntoStore(store, "telli");
    await seedFixtureIntoStore(store, "arbio");

    const wall = await loadWallData(store, { baseUrl: "http://localhost:3000" });

    expect(wall.brief).toBe(SHARED_WALL_BRIEF);
    expect(wall.brands.length).toBeGreaterThanOrEqual(3);
    expect(wall.brands.map((b) => b.brand)).toEqual(["telli", "arbio", "qontext"]);

    const [telli, arbio, qontext] = wall.brands;

    // Live vs fallback origin
    expect(telli.origin).toBe("store");
    expect(arbio.origin).toBe("store");
    expect(qontext.origin).toBe("fallback");

    // Distinct palettes extracted from real Brand home Files
    expect(telli.palette.canvas).toBe("#FCFAF5");
    expect(telli.palette.accent).toBe("#004FE1");
    expect(telli.palette.secondaryAccent).toBe("#FF480B");

    expect(arbio.palette.canvas).toBe("#121212");
    expect(arbio.palette.accent).toBe("#DDF299");

    expect(qontext.palette.canvas).toBe("#09090B");
    expect(qontext.palette.accent).toBe("#FFFFFF");

    // Palettes and accents are genuinely distinct across all 3 Brands
    expect(new Set([telli.palette.canvas, arbio.palette.canvas, qontext.palette.canvas]).size).toBe(3);
    expect(new Set([telli.palette.accent, arbio.palette.accent, qontext.palette.accent]).size).toBe(3);

    // Distinct typographic systems & pacing cadences
    expect(telli.typography.headlineStyle).toBe("editorial-serif");
    expect(telli.typography.headlineFont).toBe("Tiempos Text");
    expect(arbio.typography.headlineStyle).toBe("tight-grotesk");
    expect(arbio.typography.headlineFont).toBe("Haas Grotesk Display");
    expect(qontext.typography.headlineStyle).toBe("swiss-mono");

    expect(new Set([telli.pacing.tempo, arbio.pacing.tempo, qontext.pacing.tempo]).size).toBe(3);

    // Real logo & brandbook illustration Assets resolved to API routes
    expect(telli.logoDarkUrl).toBe("/api/brands/telli/assets/logo/telli-logo-dark.svg");
    expect(telli.illustrationUrls.length).toBeGreaterThanOrEqual(2);
    expect(arbio.logoUrl).toBe("/api/brands/arbio/assets/logo/arbio-wordmark.svg");

    // Three-word character lines & 4 timed scenes per Brand
    expect(telli.characterLine).toBe("intelligent, warm, human");
    expect(arbio.characterLine).toBe("warm, real homes");
    expect(qontext.characterLine).toBe("sharp, structured, agent-ready");

    for (const entry of wall.brands) {
      expect(entry.scenes).toHaveLength(4);
      expect(entry.verdict.verdict).toBe("pass");
      expect(entry.verdict.score).toBeGreaterThanOrEqual(80);
      expect(entry.mcpUrl).toBe(`http://localhost:3000/api/mcp/${entry.brand}`);
      expect(entry.studioHref).toBe(`/brands/${entry.brand}/studio`);
      expect(entry.brandHomeHref).toBe(`/brands/${entry.brand}`);
    }
  });

  it("switches Qontext to live BrandStore data once onboarded and dynamically styles extra Brands", async () => {
    const store = createMemoryBrandStore();
    await seedFixtureIntoStore(store, "telli");
    await seedFixtureIntoStore(store, "arbio");

    // Simulate live onboarding of Qontext into ClickHouse
    await store.writeFile({
      brand: "qontext",
      path: "README.md",
      content: "# Qontext\n\n## The Brand in one line\n\nStructured context for every AI agent. [src: web:https://qontext.ai]\n",
      source: "onboarding",
      author: "onboarding-agent",
    });
    await store.writeFile({
      brand: "qontext",
      path: "identity/colors.md",
      content: "| Name | Hex | Use |\n| --- | --- | --- |\n| Obsidian | #09090B | Dark canvas [src: web:https://qontext.ai] |\n| Pure White | #FFFFFF | Foreground [src: web:https://qontext.ai] |\n",
      source: "onboarding",
      author: "onboarding-agent",
    });

    // Add a 4th extra onboarded Brand
    await store.writeFile({
      brand: "velvet",
      path: "README.md",
      content: "# Velvet\n\n## The Brand in one line\n\nWarm botanical fragrances made in Berlin. [src: web:https://velvet.example]\n",
      source: "onboarding",
      author: "onboarding-agent",
    });
    await store.writeFile({
      brand: "velvet",
      path: "identity/colors.md",
      content: "| Name | Hex | Use |\n| --- | --- | --- |\n| Cream | #FAF6EE | Light canvas [src: css:velvet.example] |\n| Espresso | #221814 | Text [src: css:velvet.example] |\n| Terracotta | #C85A32 | Accent [src: css:velvet.example] |\n",
      source: "onboarding",
      author: "onboarding-agent",
    });

    const wall = await loadWallData(store);
    expect(wall.brands.map((b) => b.brand)).toEqual(["telli", "arbio", "qontext", "velvet"]);

    const qontext = wall.brands.find((b) => b.brand === "qontext")!;
    expect(qontext.origin).toBe("store");
    expect(qontext.oneLiner).toBe("Structured context for every AI agent.");

    const velvet = wall.brands.find((b) => b.brand === "velvet")!;
    expect(velvet.origin).toBe("store");
    expect(velvet.themePreset).toBe("custom");
    expect(velvet.palette.canvas).toBe("#FAF6EE");
    expect(velvet.palette.accent).toBe("#C85A32");
    expect(velvet.scenes).toHaveLength(4);
  });

  it("persists exemplary/wall-tiktok.md and logs passing brand_police Verdicts read back from Retrieval log", async () => {
    const store = createMemoryBrandStore();
    await seedFixtureIntoStore(store, "telli");
    await seedFixtureIntoStore(store, "arbio");

    const { persisted, payload } = await generateWallOutputs(store, { client: "wall-test" });
    expect(persisted.map((p) => p.brand).sort()).toEqual(["arbio", "telli"]);

    const arbioOutput = await store.readFile("arbio", WALL_OUTPUT_PATH);
    expect(arbioOutput).not.toBeNull();
    expect(arbioOutput!.content).toContain(SHARED_WALL_BRIEF);
    expect(arbioOutput!.content).toContain("warm, real homes");

    const arbioEntry = payload.brands.find((b) => b.brand === "arbio")!;
    expect(arbioEntry.outputFilePath).toBe(WALL_OUTPUT_PATH);
    expect(arbioEntry.outputFileVersion).toBe(1);
    expect(arbioEntry.verdict.source).toBe("retrieval_log");
    expect(arbioEntry.verdict.verdict).toBe("pass");
    expect(arbioEntry.verdict.score).toBe(94);
  });

  it("detects stored MP4 wall Asset when present and renders valid markdown output", () => {
    const fallbackQontext = buildFallbackWallBrand("qontext");
    const md = buildWallOutputMarkdown(fallbackQontext, ["get_brand", "get_skill"]);
    expect(md).toContain("get_brand, get_skill");
    expect(md).toContain("sharp, structured, agent-ready");

    const withVideo = extractWallBrandFromFiles({
      brand: "arbio",
      files: {},
      assets: [{ path: "assets/wall/tiktok.mp4", contentType: "video/mp4" }],
    });
    expect(withVideo.videoUrl).toBe("/api/brands/arbio/assets/wall/tiktok.mp4");
  });
});
