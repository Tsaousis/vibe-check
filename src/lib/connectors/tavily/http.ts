import type { Tavily, TavilyResponse, TavilyResult, TavilySearchOptions } from "./types";

const ENDPOINT = "https://api.tavily.com/search";

/** Live Tavily search over HTTP. Needs `TAVILY_API_KEY`. */
export class HttpTavily implements Tavily {
  constructor(
    private apiKey = process.env.TAVILY_API_KEY,
    private fetchImpl: typeof fetch = fetch,
  ) {
    if (!apiKey) throw new Error("TAVILY_API_KEY is not set");
  }

  async search(query: string, options: TavilySearchOptions = {}): Promise<TavilyResponse> {
    const res = await this.fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        query,
        max_results: options.maxResults ?? 5,
        search_depth: options.searchDepth ?? "basic",
        topic: options.topic ?? "general",
        ...(options.includeDomains ? { include_domains: options.includeDomains } : {}),
        ...(options.excludeDomains ? { exclude_domains: options.excludeDomains } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Tavily search failed: ${res.status} ${await res.text().catch(() => "")}`.trim());
    const data = (await res.json()) as { query?: string; answer?: string | null; results?: Partial<TavilyResult>[] };
    return {
      query: data.query ?? query,
      ...(data.answer ? { answer: data.answer } : {}),
      results: (data.results ?? [])
        .filter((r): r is Partial<TavilyResult> & { url: string } => typeof r.url === "string")
        .map((r) => ({ title: r.title ?? r.url, url: r.url, content: r.content ?? "", score: r.score ?? 0 })),
    };
  }
}
