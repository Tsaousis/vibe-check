import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { BrandId, RawSource } from "@/domain";
import {
  fetchNotionWorkspace,
  notionRawSources,
  splitNotionTargets,
  type NotionOptions,
} from "@/connectors/notion";
import { propose } from "./propose";
import { syncConnectedSource } from "./sync-connected-source";

export async function syncNotionSource(
  deps: { store: BrandStore; llm: Llm },
  brand: BrandId,
  targets: string | string[],
  options: NotionOptions = {},
) {
  const parsed = splitNotionTargets(targets);
  return syncConnectedSource(deps.store, brand, {
    kind: "notion",
    targets: parsed,
    async fetchSources() {
      const workspace = await fetchNotionWorkspace(parsed, options);
      return {
        sources: notionRawSources(brand, workspace),
        skipped: workspace.skipped,
      };
    },
    propose: (source: RawSource) =>
      propose(deps, brand, "source_sync", {
        text: source.text,
        source: { kind: "notion", detail: source.url.replace(/^https?:\/\//, "") },
        context: { trigger: "notion · Source sync", permalink: source.url },
      }),
  });
}
