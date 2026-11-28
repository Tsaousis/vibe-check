import type { Llm, Research } from "@/ai";
import type { BrandStore } from "@/brand-store";
import { fromPlatformStore } from "@/intel/brand-store/adapter";
import type { Tavily } from "@/intel/connectors/tavily";
import { fromAiLlm } from "@/intel/llm";

/** The intelligence agents (onboarding, brand-police, Skill writer, Reference scout) on the platform's seams. */
export function intelDeps(deps: { store: BrandStore; llm: Llm; research?: Research }) {
  const research = deps.research;
  const tavily: Tavily = {
    async search(query, options = {}) {
      if (!research) throw new Error("No Research provider configured");
      const results = await research.search({ query, maxResults: options.maxResults, includeDomains: options.includeDomains });
      return { query, results: results.map((r) => ({ title: r.title, url: r.url, content: r.content, score: r.score ?? 0 })) };
    },
  };
  return { store: fromPlatformStore(deps.store), llm: fromAiLlm(deps.llm), tavily };
}
