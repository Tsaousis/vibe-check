import { describe, expect, it } from "vitest";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { extractRules, parseFile } from "@/intel/markdown";

describe("InMemoryBrandStore", () => {
  it("is append-only: writes create Versions and reads resolve the latest", async () => {
    const s = new InMemoryBrandStore();
    await s.writeFile({ brand: "b", path: "voice/tone.md", content: "v1", source: "t", author: "a" });
    await s.writeFile({ brand: "b", path: "voice/tone.md", content: "v2", source: "t", author: "a" });
    expect((await s.readFile("b", "voice/tone.md"))?.content).toBe("v2");
    expect((await s.readFile("b", "voice/tone.md", 1))?.content).toBe("v1");
    await s.writeFile({ brand: "b", path: "voice/tone.md", content: null, source: "t", author: "a" });
    expect(await s.listFiles("b")).toEqual([]);
    expect(await s.history("b", "voice/tone.md")).toHaveLength(3);
  });

  it("seeds the fixture Brand and exposes sourced Rules", async () => {
    const s = new InMemoryBrandStore();
    await seedFromDir(s, "arbio", "tests/fixtures/brands/arbio");
    expect((await s.listFiles("arbio")).length).toBeGreaterThanOrEqual(6);
    const tone = await s.readFile("arbio", "voice/tone.md");
    const { frontmatter, body } = parseFile(tone!.content);
    expect(frontmatter.how_to_use).toBeTruthy();
    expect(extractRules(body).every((r) => r.sources.length > 0)).toBe(true);
    expect((await s.grep("arbio", "faces"))[0].path).toBe("identity/imagery.md");
  });
});
