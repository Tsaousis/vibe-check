import type { Research, ResearchRequest, ResearchResult } from "./types";

/** Thin Tavily REST client. */
export class TavilyResearch implements Research {
  constructor(private readonly apiKey = process.env.TAVILY_API_KEY ?? "") {}

  private async post<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
    if (!this.apiKey) throw new Error("TAVILY_API_KEY is not set");
    const res = await fetch(`https://api.tavily.com/${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Tavily ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }

  async search(req: ResearchRequest): Promise<ResearchResult[]> {
    const json = await this.post<{ results: ResearchResult[] }>("search", {
      query: req.query,
      max_results: req.maxResults ?? 5,
      include_domains: req.includeDomains,
    });
    return json.results.map((r) => ({ url: r.url, title: r.title, content: r.content, score: r.score }));
  }

  async crawl(req: { url: string; limit?: number; instructions?: string }): Promise<ResearchResult[]> {
    const json = await this.post<{ results: { url: string; raw_content: string }[] }>("crawl", {
      url: req.url,
      limit: req.limit ?? 20,
      instructions: req.instructions,
    });
    return json.results.map((r) => ({ url: r.url, title: r.url, content: r.raw_content }));
  }
}
