import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { crawlWebsite, fixtureFetcher } from "@/intel/connectors";
import type { OnboardEvent } from "@/intel/types";

const fetcher = fixtureFetcher("tests/fixtures/websites/qontext");
const now = () => new Date("2026-11-28T12:00:00Z");

describe("website connector (recorded qontext.ai)", () => {
  it("reads the homepage and key pages into RawSources without interpreting taste", async () => {
    const site = await crawlWebsite("qontext", "https://qontext.ai", { fetcher, now, maxImages: 2 });
    const pages = site.sources.filter((s) => s.kind === "web").map((s) => s.url);
    expect(pages[0]).toBe("https://qontext.ai/");
    expect(pages.length).toBeGreaterThanOrEqual(4);
    expect(site.sources.every((s) => s.brand === "qontext" && s.fetched_at === now().toISOString())).toBe(true);
    expect(site.sources.find((s) => s.url === "https://qontext.ai/")?.text).toContain("context repository");
  });

  it("extracts the colours and fonts the site actually uses", async () => {
    const site = await crawlWebsite("qontext", "https://qontext.ai", { fetcher, now, maxImages: 2 });
    const hexes = site.palette.map((s) => s.hex);
    expect(hexes.slice(0, 3)).toEqual(expect.arrayContaining(["#000000", "#0099FF", "#FFFFFF"]));
    expect(site.fonts.map((f) => f.family)).toEqual(expect.arrayContaining(["Inter", "Fragment Mono"]));
  });

  it("saves logo, favicon and key images with original URL, date and hash", async () => {
    const site = await crawlWebsite("qontext", "https://qontext.ai", { fetcher, now, maxImages: 2 });
    const roles = site.assets.map((a) => a.role);
    expect(roles).toContain("logo");
    expect(roles).toContain("favicon");
    expect(roles.filter((r) => r === "image").length).toBe(2);
    for (const { asset, bytes } of site.assets) {
      expect(asset.originalUrl).toMatch(/^(https?:|data:)/);
      expect(asset.fetchedAt).toBe(now().toISOString());
      expect(asset.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
  });

  it("finds linked public socials and streams progress events", async () => {
    const events: OnboardEvent[] = [];
    const site = await crawlWebsite("qontext", "https://qontext.ai", { fetcher, now, maxImages: 2, onEvent: (e) => events.push(e) });
    expect(site.socialLinks.some((u) => u.includes("linkedin.com/company/"))).toBe(true);
    const found = events.filter((e) => e.type === "found").map((e) => (e.type === "found" ? e.what : ""));
    expect(found).toEqual(expect.arrayContaining(["swatch", "font", "logo"]));
    expect(events[0]).toMatchObject({ type: "reading", url: "https://qontext.ai/" });
  });

  it("logs an unreachable site as skipped instead of throwing", async () => {
    const events: OnboardEvent[] = [];
    const site = await crawlWebsite("nope", "https://nope.example", { fetcher, onEvent: (e) => events.push(e) });
    expect(site.sources).toEqual([]);
    expect(events.some((e) => e.type === "skipped")).toBe(true);
  });
});
