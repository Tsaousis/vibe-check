import type { BrandStore as PlatformStore } from "@/brand-store";
import type { Asset, BrandId, RetrievalEvent } from "@/intel/types";
import type { BrandStore, GrepHit, WriteFileInput } from "./types";

const strip = <T extends { frontmatter?: unknown }>(v: T) => {
  const { frontmatter: _frontmatter, ...rest } = v;
  return rest;
};

/** Run the agents on the platform's ClickHouse BrandStore. */
export function fromPlatformStore(store: PlatformStore): BrandStore {
  return {
    listBrands: () => store.listBrands(),
    async listFiles(brand, prefix) {
      return (await store.listFiles(brand, prefix ? { prefix } : undefined)).map((e) => e.path);
    },
    async readFile(brand, path, version) {
      const f = await store.readFile(brand, path, version);
      return f ? strip(f) : null;
    },
    async writeFile({ brand, path, content, source, author }: WriteFileInput) {
      const v =
        content === null
          ? await store.deleteFile(brand, path, { source, author })
          : await store.writeFile({ brand, path, content, source, author });
      return strip(v);
    },
    async history(brand, path) {
      return (await store.fileHistory(brand, path)).map(strip);
    },
    async grep(brand, pattern): Promise<GrepHit[]> {
      if (typeof pattern === "string") return (await store.grep(brand, pattern)).map(({ path, line, text }) => ({ path, line, text }));
      const hits: GrepHit[] = [];
      for (const path of await this.listFiles(brand)) {
        const f = await store.readFile(brand, path);
        f?.content.split("\n").forEach((text, i) => {
          pattern.lastIndex = 0;
          if (pattern.test(text)) hits.push({ path, line: i + 1, text });
        });
      }
      return hits;
    },
    async search(brand, query, k = 5) {
      return (await store.search(brand, query, { limit: k })).map((h) => ({ path: h.path, line: 1, text: h.snippet }));
    },
    async readAsset(brand, path) {
      const a = await store.readAsset(brand, path);
      if (!a) return null;
      const { contentType, ...meta } = a.meta;
      return { asset: { ...meta, mime: contentType ?? "application/octet-stream" }, bytes: new Uint8Array(a.data) };
    },
    async writeAsset(brand, asset: Asset, bytes) {
      const { path, mime, ...meta } = asset;
      await store.writeAsset(brand, path, bytes, { ...meta, contentType: mime });
      return asset;
    },
    async logEvent(e: RetrievalEvent) {
      await store.logEvent({ ...e, args: (e.args ?? {}) as Record<string, unknown>, score: e.score ?? null });
    },
    async events(brand: BrandId) {
      return (await store.listEvents(brand)).map((e) => ({ ...e, score: e.score ?? undefined }));
    },
  };
}
