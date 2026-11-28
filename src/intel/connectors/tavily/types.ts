export interface TavilySearchOptions {
  maxResults?: number;
  searchDepth?: "basic" | "advanced";
  topic?: "general" | "news";
  includeDomains?: string[];
  excludeDomains?: string[];
}

export interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface TavilyResponse {
  query: string;
  answer?: string;
  results: TavilyResult[];
}

/** The only thing agents see of Tavily; swap `HttpTavily` for `FixtureTavily` in tests. */
export interface Tavily {
  search(query: string, options?: TavilySearchOptions): Promise<TavilyResponse>;
}
