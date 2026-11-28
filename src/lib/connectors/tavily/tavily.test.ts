import { describe, expect, it } from "vitest";
import { FixtureTavily, HttpTavily, research } from "@/lib/connectors/tavily";

const FIXTURE = "src/lib/connectors/tavily/fixtures/arbio-references.json";

describe("Tavily connector", () => {
  it("HttpTavily posts the query with the key and normalises results", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(
        JSON.stringify({ query: "q", answer: null, results: [{ title: "T", url: "https://x.com", content: "c", score: 0.5 }, { title: "no url" }] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const res = await new HttpTavily("tvly-test", fetchImpl).search("q", { maxResults: 2 });
    expect(res).toEqual({ query: "q", results: [{ title: "T", url: "https://x.com", content: "c", score: 0.5 }] });
    expect(seen[0].url).toBe("https://api.tavily.com/search");
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tvly-test");
    expect(JSON.parse(String(seen[0].init.body))).toMatchObject({ query: "q", max_results: 2 });
  });

  it("HttpTavily fails loudly on HTTP errors and without a key", async () => {
    const fetchImpl = (async () => new Response("rate limited", { status: 429 })) as unknown as typeof fetch;
    await expect(new HttpTavily("k", fetchImpl).search("q")).rejects.toThrow(/429/);
    expect(() => new HttpTavily("")).toThrow(/TAVILY_API_KEY/);
  });

  it("research() turns results into RawSources without interpreting them", async () => {
    const tavily = await FixtureTavily.fromFile(FIXTURE);
    const sources = await research(tavily, "arbio", "Top hospitality brands with a strong visual identity", { maxResults: 2 }, () => new Date("2026-11-28T12:00:00Z"));
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({ brand: "arbio", kind: "web", url: "https://acehotel.com/about", fetched_at: "2026-11-28T12:00:00.000Z", assets: [] });
    expect(sources[0].text).toContain("Ace Hotel");
    expect(sources[0].meta).toMatchObject({ provider: "tavily" });
  });

  it("FixtureTavily is strict by default and can answer empty", async () => {
    await expect(new FixtureTavily().search("unknown")).rejects.toThrow(/no fixture/);
    expect((await new FixtureTavily({}, "empty").search("unknown")).results).toEqual([]);
  });
});

describe.skipIf(!process.env.TAVILY_LIVE || !process.env.TAVILY_API_KEY)("Tavily live (TAVILY_LIVE=1)", () => {
  it("returns real results", async () => {
    const res = await new HttpTavily().search("top design-led hospitality brands", { maxResults: 3 });
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0].url).toMatch(/^https?:\/\//);
  }, 30_000);
});
