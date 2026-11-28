import { describe, expect, it } from "vitest";
import { FixtureTavily, research } from "@/intel/connectors/tavily";

const FIXTURE = "src/intel/connectors/tavily/fixtures/arbio-references.json";

describe("Tavily connector", () => {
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
