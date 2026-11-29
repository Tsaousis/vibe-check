import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { BrandId, RawSource } from "@/domain";
import { fetchFigmaLibrary, figmaRawSources, type FigmaOptions } from "@/connectors/figma";
import { propose } from "./propose";
import { syncConnectedSource } from "./sync-connected-source";

export async function syncFigmaSource(
  deps: { store: BrandStore; llm: Llm },
  brand: BrandId,
  target: string,
  options: FigmaOptions = {},
) {
  return syncConnectedSource(deps.store, brand, {
    kind: "figma",
    targets: [target],
    async fetchSources() {
      const library = await fetchFigmaLibrary(target, options);
      return { sources: figmaRawSources(brand, library), skipped: library.skipped };
    },
    propose: (source: RawSource) =>
      propose(deps, brand, "source_sync", {
        text: source.text,
        source: { kind: "figma", detail: source.url.replace(/^https?:\/\//, "") },
        context: { trigger: "figma · Source sync", permalink: source.url },
      }),
  });
}
