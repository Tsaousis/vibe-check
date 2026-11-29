import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { BrandId, RawSource } from "@/domain";
import { canvaRawSources, fetchCanvaLibrary, type CanvaOptions } from "@/connectors/canva";
import { propose } from "./propose";
import { syncConnectedSource } from "./sync-connected-source";

export async function syncCanvaSource(
  deps: { store: BrandStore; llm: Llm },
  brand: BrandId,
  options: CanvaOptions = {},
) {
  const targets = options.designs?.length ? options.designs : [options.query ?? "recent-designs"];
  return syncConnectedSource(deps.store, brand, {
    kind: "canva",
    targets,
    async fetchSources() {
      const library = await fetchCanvaLibrary(options);
      return { sources: canvaRawSources(brand, library), skipped: library.skipped };
    },
    propose: (source: RawSource) =>
      propose(deps, brand, "source_sync", {
        text: source.text,
        source: { kind: "canva", detail: source.url.replace(/^https?:\/\//, "") },
        context: { trigger: "canva · Source sync", permalink: source.url },
      }),
  });
}
