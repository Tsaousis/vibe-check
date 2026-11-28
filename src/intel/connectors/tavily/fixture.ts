import { readFile } from "node:fs/promises";
import type { Tavily, TavilyResponse, TavilySearchOptions } from "./types";

export type TavilyFixtures = Record<string, TavilyResponse | Error>;

const key = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");

/** Offline Tavily for tests: answers are recorded responses keyed by query (case/space-insensitive). */
export class FixtureTavily implements Tavily {
  readonly calls: { query: string; options?: TavilySearchOptions }[] = [];
  private fixtures = new Map<string, TavilyResponse | Error>();

  constructor(
    fixtures: TavilyFixtures = {},
    private onMissing: "error" | "empty" = "error",
  ) {
    for (const [q, r] of Object.entries(fixtures)) this.fixtures.set(key(q), r);
  }

  static async fromFile(path: string, onMissing: "error" | "empty" = "error") {
    return new FixtureTavily(JSON.parse(await readFile(path, "utf8")) as TavilyFixtures, onMissing);
  }

  async search(query: string, options?: TavilySearchOptions): Promise<TavilyResponse> {
    this.calls.push({ query, options });
    const r = this.fixtures.get(key(query));
    if (r instanceof Error) throw r;
    if (r) return { ...r, results: r.results.slice(0, options?.maxResults ?? r.results.length) };
    if (this.onMissing === "empty") return { query, results: [] };
    throw new Error(`FixtureTavily: no fixture for query "${query}"`);
  }
}
