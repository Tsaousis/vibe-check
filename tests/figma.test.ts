import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { parseRules } from "@/domain";
import { getConnector } from "@/connectors";
import { assertFigmaImageUrl, fetchFigmaLibrary, parseFigmaFileKey } from "@/connectors/figma";
import { loadFigmaRecording, replayFigmaFetch, type FigmaRecording } from "@/connectors/figma-recording";
import { importFigmaLibrary, mergeFigmaSection, onboardFigma } from "@/brand-service/figma";
import type { OnboardEvent } from "@/brand-service";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const rec: FigmaRecording = await loadFigmaRecording("arbio-library");
const FILE_URL = `https://www.figma.com/design/${rec.fileKey}/Arbio-Brand-Library?node-id=0-1`;

async function collect(events: AsyncIterable<OnboardEvent>): Promise<OnboardEvent[]> {
  const out: OnboardEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

describe("Figma connector", () => {
  it("parses file keys from Figma URLs", () => {
    expect(parseFigmaFileKey(FILE_URL)).toBe(rec.fileKey);
    expect(parseFigmaFileKey(`https://www.figma.com/file/${rec.fileKey}/x`)).toBe(rec.fileKey);
    expect(parseFigmaFileKey("https://www.figma.com/design/abcDEF12345/x/branch/BRANCHkey99/x")).toBe("BRANCHkey99");
    expect(() => parseFigmaFileKey("https://example.com")).toThrow(/Not a Figma/);
  });

  it("returns colour and text styles, variables and logo frames as RawSources", async () => {
    const connector = getConnector("figma")!;
    expect(connector.available).toBe(true);
    const sources = await connector.fetch({ brand: "arbio", target: FILE_URL, options: { token: "t", fetch: replayFigmaFetch(rec) } });
    expect(sources.every((s) => s.kind === "figma" && s.brand === "arbio")).toBe(true);
    const text = sources.map((s) => s.text).join("\n");
    expect(text).toContain("Brand/Forest: #1F3D36");
    expect(text).toContain("Display/H1: Fraunces, 400, 56px");
    expect(text).toContain("color/button (color): {color/primary}");
    expect(text).not.toContain("Shadow/Soft");
    const logos = sources.find((s) => s.url.endsWith("#logos"))!;
    expect(logos.assets.map((a) => a.alt)).toEqual(["Logo / Wordmark", "Logomark"]);
  });

  it("skips variables when the plan has no access instead of failing", async () => {
    const fetch = replayFigmaFetch(rec, { [`/v1/files/${rec.fileKey}/variables/local`]: { status: 403, json: { status: 403, error: true, message: "Forbidden" } } });
    const lib = await fetchFigmaLibrary(rec.fileKey, { token: "t", fetch });
    expect(lib.variables).toEqual([]);
    expect(lib.colors.length).toBe(4);
    expect(lib.skipped.join()).toMatch(/variables.*403/);
  });

  it("requires a token", async () => {
    vi.stubEnv("FIGMA_TOKEN", "");
    await expect(fetchFigmaLibrary(rec.fileKey)).rejects.toThrow(/FIGMA_TOKEN/);
  });
});

describe("Figma import into the Brand home", () => {
  it("adds styles to identity Files with Figma Sources and exports logo frames as Assets", async () => {
    const brand = uniqueBrand("figma");
    await store.writeFile({ brand, path: "identity/colors.md", content: "---\nconfidence: medium\n---\n\n# Colours\n\n- Backgrounds are light. [src: web:https://arbio.com]\n", source: "seed", author: "fixture" });
    const fetch = replayFigmaFetch(rec);
    const events = await collect(onboardFigma({ store, fetch }, brand, FILE_URL, { token: "t" }));

    expect(events.at(-1)).toEqual({ type: "done", brand, files: ["identity/colors.md", "identity/typography.md", "identity/tokens.md", "identity/logo.md"] });

    const colors = (await store.readFile(brand, "identity/colors.md"))!;
    expect(colors.version).toBe(2);
    expect(colors.content).toContain("Backgrounds are light."); // existing Rules kept
    const rules = parseRules(colors.content);
    const forest = rules.find((r) => r.text.startsWith("Brand/Forest"))!;
    expect(forest.sources).toEqual([{ kind: "figma", detail: `${rec.fileKey}/Brand/Forest` }]);
    expect(forest.text).toContain("#1F3D36");

    const typo = (await store.readFile(brand, "identity/typography.md"))!;
    expect(typo.frontmatter.confidence).toBe("high");
    expect(parseRules(typo.content).some((r) => r.text.includes("**Fraunces**") && r.sources[0].kind === "figma")).toBe(true);

    const assets = await store.listAssets(brand);
    expect(assets.map((a) => a.path)).toEqual(["assets/logo/figma-logo-wordmark.svg", "assets/logo/figma-logomark.svg"]);
    expect(assets[0].originalUrl).toBe(`https://www.figma.com/design/${rec.fileKey}?node-id=2-2`);
    expect((await store.readAsset(brand, "assets/logo/figma-logomark.svg"))!.data.toString()).toContain("<svg");
    const logo = (await store.readFile(brand, "identity/logo.md"))!;
    expect(logo.content).toContain("](assets/logo/figma-logo-wordmark.svg)");
    expect(logo.content).not.toContain("assets/assets/");
    expect(parseRules(logo.content).every((r) => r.sources[0].kind === "figma")).toBe(true);
    expect(events.filter((e) => e.type === "asset")).toHaveLength(2);
  });

  it("re-importing an unchanged library writes no new Version", async () => {
    const brand = uniqueBrand("figma");
    const fetch = replayFigmaFetch(rec);
    const lib = await fetchFigmaLibrary(rec.fileKey, { token: "t", fetch });
    await collect(importFigmaLibrary({ store, fetch }, brand, lib));
    const again = await collect(importFigmaLibrary({ store, fetch }, brand, lib));
    expect(again.filter((e) => e.type === "file")).toEqual([]);
    expect((await store.readFile(brand, "identity/colors.md"))!.version).toBe(1);
  });

  it("escapes table cells and keeps multi-line style descriptions on one Rule line", async () => {
    const brand = uniqueBrand("figma");
    const fetch = replayFigmaFetch(rec);
    const lib = await fetchFigmaLibrary(rec.fileKey, { token: "t", fetch });
    lib.colors[0] = { ...lib.colors[0], description: "Headlines | links\nand buttons" };
    await collect(importFigmaLibrary({ store, fetch }, brand, lib));
    const colors = (await store.readFile(brand, "identity/colors.md"))!.content;
    expect(colors).toContain("| Headlines \\| links and buttons |");
    expect(parseRules(colors).find((r) => r.text.startsWith(lib.colors[0].name))!.text).toContain("(Headlines | links and buttons)");
  });

  it("replacing the Figma section refreshes `updated:` in the frontmatter only", () => {
    const first = mergeFigmaSection(null, "identity/colors.md", "<!-- figma:start -->\nold\n<!-- figma:end -->", "2026-01-01");
    const withBody = first.replace("# ", "updated: 2026-01-01 is not frontmatter\n\n# ");
    const next = mergeFigmaSection(withBody, "identity/colors.md", "<!-- figma:start -->\nnew\n<!-- figma:end -->", "2026-02-02");
    expect(next).toMatch(/^---[\s\S]*updated: 2026-02-02[\s\S]*---/);
    expect(next).toContain("updated: 2026-01-01 is not frontmatter");
    expect(mergeFigmaSection(next, "identity/colors.md", "<!-- figma:start -->\nnew\n<!-- figma:end -->", "2026-03-03")).toBe(next);
  });

  it("brand-service onboard with only the Figma toggle runs the real connector", async () => {
    const brand = uniqueBrand("figma");
    vi.stubEnv("FIGMA_TOKEN", "t");
    vi.stubGlobal("fetch", replayFigmaFetch(rec));
    const events = await collect(service.onboard(brand, "https://arbio.com", { connectors: ["figma"], targets: { figma: FILE_URL } }));
    expect(events.filter((e) => e.type === "file").map((e) => (e as { path: string }).path)).toContain("identity/colors.md");
    expect((await store.listFiles(brand, { prefix: "identity/" })).length).toBe(4);
  });

  it("blocks SSRF and non-Figma logo export URLs", async () => {
    expect(assertFigmaImageUrl("https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/abc").hostname).toBe("figma-alpha-api.s3.us-west-2.amazonaws.com");
    for (const bad of [
      "http://169.254.169.254/latest/meta-data/",
      "http://127.0.0.1:8123/ping",
      "https://evil.example/logo.svg",
      "http://figma-alpha-api.s3.us-west-2.amazonaws.com/images/abc",
    ]) {
      expect(() => assertFigmaImageUrl(bad), bad).toThrow();
    }

    const brand = uniqueBrand("figma");
    const fetchSpy = vi.fn();
    const events = await collect(
      importFigmaLibrary(
        { store, fetch: fetchSpy },
        brand,
        {
          fileKey: rec.fileKey,
          fileName: "Test",
          fileUrl: FILE_URL,
          colors: [],
          texts: [],
          variables: [],
          skipped: [],
          logos: [{ name: "Evil Logo", nodeId: "1:1", url: "http://169.254.169.254/latest/meta-data/", format: "svg" }],
        },
      ),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(events.some((e) => e.type === "error" && e.message.includes("blocked unsafe logo URL"))).toBe(true);
  });
});
