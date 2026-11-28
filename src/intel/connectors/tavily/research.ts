import type { BrandId, RawSource } from "@/intel/types";
import type { Tavily, TavilySearchOptions } from "./types";

/** Tavily research as connector output. Never interprets taste; one RawSource per result. */
export async function research(
  tavily: Tavily,
  brand: BrandId,
  query: string,
  options?: TavilySearchOptions,
  now: () => Date = () => new Date(),
): Promise<RawSource[]> {
  const res = await tavily.search(query, options);
  const fetched_at = now().toISOString();
  return res.results.map((r) => ({
    brand,
    kind: "web",
    url: r.url,
    fetched_at,
    text: r.content ? `${r.title}\n\n${r.content}` : r.title,
    meta: { provider: "tavily", query: res.query, title: r.title, score: r.score },
    assets: [],
  }));
}
