import type { Asset, BrandId, FileVersion, RetrievalEvent } from "@/intel/types";
import type { BrandStore, GrepHit, WriteFileInput } from "./types";

/** In-memory BrandStore for tests and local dev until the ClickHouse store lands (VIB-6). */
export class InMemoryBrandStore implements BrandStore {
  private versions: FileVersion[] = [];
  private assets = new Map<string, { asset: Asset; bytes: Uint8Array }>();
  private log: RetrievalEvent[] = [];

  async listBrands() {
    return [...new Set(this.versions.map((v) => v.brand))];
  }

  private latest(brand: BrandId): Map<string, FileVersion> {
    const m = new Map<string, FileVersion>();
    for (const v of this.versions) {
      if (v.brand !== brand) continue;
      const cur = m.get(v.path);
      if (!cur || v.version > cur.version) m.set(v.path, v);
    }
    return m;
  }

  async listFiles(brand: BrandId, prefix = "") {
    return [...this.latest(brand).values()]
      .filter((v) => !v.deleted && v.path.startsWith(prefix))
      .map((v) => v.path)
      .sort();
  }

  async readFile(brand: BrandId, path: string, version?: number) {
    if (version !== undefined) {
      return this.versions.find((v) => v.brand === brand && v.path === path && v.version === version) ?? null;
    }
    const v = this.latest(brand).get(path);
    return v && !v.deleted ? v : null;
  }

  async writeFile(input: WriteFileInput) {
    const prev = this.latest(input.brand).get(input.path);
    const v: FileVersion = {
      brand: input.brand,
      path: input.path,
      version: (prev?.version ?? 0) + 1,
      content: input.content ?? "",
      source: input.source,
      author: input.author,
      deleted: input.content === null,
      ts: new Date().toISOString(),
    };
    this.versions.push(v);
    return v;
  }

  async history(brand: BrandId, path: string) {
    return this.versions.filter((v) => v.brand === brand && v.path === path).sort((a, b) => a.version - b.version);
  }

  async grep(brand: BrandId, pattern: string | RegExp) {
    const re = typeof pattern === "string" ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : pattern;
    const hits: GrepHit[] = [];
    for (const v of this.latest(brand).values()) {
      if (v.deleted) continue;
      v.content.split("\n").forEach((text, i) => {
        if (re.test(text)) hits.push({ path: v.path, line: i + 1, text });
      });
    }
    return hits;
  }

  async search(brand: BrandId, query: string, k = 10) {
    const terms = query.toLowerCase().split(/\W+/).filter(Boolean);
    const scored: (GrepHit & { s: number })[] = [];
    for (const v of this.latest(brand).values()) {
      if (v.deleted) continue;
      v.content.split("\n").forEach((text, i) => {
        const t = text.toLowerCase();
        const s = terms.filter((w) => t.includes(w)).length;
        if (s) scored.push({ path: v.path, line: i + 1, text, s });
      });
    }
    return scored.sort((a, b) => b.s - a.s).slice(0, k).map((h) => ({ path: h.path, line: h.line, text: h.text }));
  }

  async readAsset(brand: BrandId, path: string) {
    return this.assets.get(`${brand}/${path}`) ?? null;
  }

  async writeAsset(brand: BrandId, asset: Asset, bytes: Uint8Array) {
    this.assets.set(`${brand}/${asset.path}`, { asset, bytes });
    return asset;
  }

  async logEvent(event: RetrievalEvent) {
    this.log.push(event);
  }

  async events(brand: BrandId) {
    return this.log.filter((e) => e.brand === brand);
  }
}
