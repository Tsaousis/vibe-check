import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { BrandId, RawSource, RuleSource } from "@/domain";
import { compileBrand } from "@/intel/agents/onboarding/compiler";
import { CONFLICTS_PATH, renderConflicts } from "@/intel/agents/onboarding/conflicts";
import { buildDigest, buildGrounding } from "@/intel/agents/onboarding/render";
import { sourceTag } from "@/intel/connectors";
import { normalizeHex, type Swatch } from "@/intel/connectors/css";
import type { RawSource as IntelRawSource, SourceTag } from "@/intel/types";
import { intelDeps } from "./intel";
import type { OnboardEvent } from "./types";

const SOURCE = "onboarding:brand-compiler";
const AUTHOR = "brand-compiler";

function asIntelSource(source: RawSource): IntelRawSource {
  return {
    brand: source.brand,
    kind: source.kind as IntelRawSource["kind"],
    url: source.url,
    fetched_at: source.fetched_at,
    text: source.text,
    assets: [],
  };
}

function asRuleSource(key: string): RuleSource {
  const separator = key.indexOf(":");
  return {
    kind: key.slice(0, separator) as RuleSource["kind"],
    detail: key.slice(separator + 1),
  };
}

function sourcePalette(sources: RawSource[]): Swatch[] {
  const counts = new Map<string, number>();
  for (const source of sources) {
    for (const match of source.text.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
      const hex = normalizeHex(match[0]);
      if (hex) counts.set(hex, (counts.get(hex) ?? 0) + 1);
    }
  }
  return [...counts].map(([hex, count]) => ({ hex, count, token: false }));
}

/** Compiles connector output through the same grounded five-pillar pipeline as website onboarding. */
export async function* compileConnectedSources(
  deps: { store: BrandStore; llm: Llm },
  brand: BrandId,
  rawSources: RawSource[],
  now = new Date(),
): AsyncGenerator<OnboardEvent> {
  if (!rawSources.length) {
    yield { type: "error", message: "No readable Sources", source: "connector" };
    yield { type: "done", brand, files: [] };
    return;
  }

  const intel = intelDeps(deps);
  const sources = rawSources.map(asIntelSource);
  const tagOf = (source: IntelRawSource): SourceTag => sourceTag(source.kind, source.url);
  const grounding = buildGrounding(sources, sourcePalette(rawSources), [], tagOf);
  const digest = buildDigest(sources, [], grounding, tagOf);
  const updated = now.toISOString().slice(0, 10);
  const compiled = await compileBrand({
    store: intel.store,
    llm: intel.llm,
    brand,
    grounding,
    parts: [{ text: digest.text }],
    updated,
    generatedAt: now.toISOString(),
    tier: "pro",
  });

  if (compiled.conflicts.length) {
    await intel.store.writeFile({
      brand,
      path: CONFLICTS_PATH,
      content: renderConflicts(compiled.conflicts, updated),
      source: SOURCE,
      author: AUTHOR,
    });
  }

  const paths = [...compiled.written.keys(), ...(compiled.conflicts.length ? [CONFLICTS_PATH] : [])];
  for (const path of paths) {
    const file = await deps.store.readFile(brand, path);
    yield { type: "file", path, version: file?.version ?? 1 };
  }
  for (const conflict of compiled.conflicts) {
    yield {
      type: "conflict",
      question: {
        id: conflict.id,
        question: conflict.question,
        options: conflict.options.map((option, index) => ({
          id: String(index + 1),
          label: option.label,
          source: option.sources[0] ? asRuleSource(option.sources[0]) : asRuleSource(`${rawSources[0].kind}:${rawSources[0].url}`),
        })),
        affectedPaths: [conflict.path],
      },
    };
  }
  yield { type: "done", brand, files: [...compiled.files.keys(), ...(compiled.conflicts.length ? [CONFLICTS_PATH] : [])] };
}
