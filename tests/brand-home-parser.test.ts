import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AssetMeta } from "@/domain";
import {
  detectFileKind,
  extractConflicts,
  formatSourceLabel,
  inferRuleConfidence,
  isLightColor,
  parseColorsFile,
  parseImageryFile,
  parseLogoFile,
  parseMarkdownBlocks,
  parseReadmeFile,
  parseTypographyFile,
  resolveAssetUrl,
  splitFrontmatter,
} from "@/lib/brand-home-parser";

const ROOT = path.resolve(import.meta.dirname, "..");

function readFixture(brand: string, relPath: string) {
  const raw = readFileSync(path.join(ROOT, "fixtures", "brands", brand, "files", relPath), "utf8");
  return splitFrontmatter(raw);
}

describe("brand-home-parser", () => {
  describe("detectFileKind & resolveAssetUrl", () => {
    it("detects specialized Brand home File kinds", () => {
      expect(detectFileKind("README.md")).toBe("readme");
      expect(detectFileKind("identity/colors.md")).toBe("colors");
      expect(detectFileKind("identity/colours.md")).toBe("colors");
      expect(detectFileKind("identity/typography.md")).toBe("typography");
      expect(detectFileKind("identity/logo.md")).toBe("logo");
      expect(detectFileKind("identity/imagery.md")).toBe("imagery");
      expect(detectFileKind("voice/tone.md")).toBe("generic");
      expect(detectFileKind("skills/arbio-tiktok/SKILL.md")).toBe("generic");
    });

    it("resolves Brand Asset paths to the assets API route", () => {
      expect(resolveAssetUrl("arbio", "assets/logo/arbio-wordmark.svg")).toBe(
        "/api/brands/arbio/assets/logo/arbio-wordmark.svg",
      );
      expect(resolveAssetUrl("telli", "./assets/brandbook/hero.webp")).toBe(
        "/api/brands/telli/assets/brandbook/hero.webp",
      );
      expect(resolveAssetUrl("telli", "/assets/logo/telli-logo-dark.svg")).toBe(
        "/api/brands/telli/assets/logo/telli-logo-dark.svg",
      );
      expect(resolveAssetUrl("arbio", "https://arbio.com/logo.svg")).toBe("https://arbio.com/logo.svg");
    });
  });

  describe("parseColorsFile", () => {
    it("parses Arbio colours table, swatches, light/dark luminance, and Rules", () => {
      const { frontmatter, body } = readFixture("arbio", "identity/colors.md");
      const parsed = parseColorsFile(body, frontmatter);

      expect(parsed.title).toBe("Colours");
      expect(parsed.swatches).toHaveLength(8);
      expect(parsed.swatches[0]).toMatchObject({
        name: "Arbio Lime",
        hex: "#DDF299",
        confidence: "high",
        isLight: true,
      });
      expect(parsed.swatches[0].sources[0]?.kind).toBe("css");
      expect(parsed.swatches[1]).toMatchObject({
        name: "Night",
        hex: "#121212",
        isLight: false,
      });
      expect(parsed.rules).toHaveLength(4);
      expect(parsed.rules[0].sources[0]?.kind).toBe("css");
      expect(isLightColor("#FFFFFF")).toBe(true);
      expect(isLightColor("#121212")).toBe(false);
    });

    it("parses telli colours table with 13 swatches and brandbook Sources", () => {
      const { frontmatter, body } = readFixture("telli", "identity/colors.md");
      const parsed = parseColorsFile(body, frontmatter);

      expect(parsed.swatches).toHaveLength(13);
      const heroBlue = parsed.swatches.find((s) => s.name === "Hero blue");
      expect(heroBlue).toBeDefined();
      expect(heroBlue?.hex).toBe("#004FE1");
      expect(heroBlue?.use).toBe("Primary blues");
      expect(heroBlue?.sources[0]).toEqual({ kind: "brandbook", detail: "brand.telli.com/colors" });
      expect(parsed.rules).toHaveLength(4);
    });

    it("extracts explicit percentage shares when present", () => {
      const md = [
        "# Colours",
        "",
        "| Name | Hex | Use | Share |",
        "| --- | --- | --- | --- |",
        "| Ink | #111111 | Primary text | 70% [src: human:Design Lead] |",
        "| Paper | #FFFFFF | Background | 30% [src: human:Design Lead] |",
      ].join("\n");
      const parsed = parseColorsFile(md, { confidence: "high" });
      expect(parsed.hasExplicitShares).toBe(true);
      expect(parsed.swatches[0].sharePercent).toBe(70);
      expect(parsed.swatches[1].sharePercent).toBe(30);
    });
  });

  describe("parseTypographyFile", () => {
    it("parses Arbio typography roles (Role: **Font**) and headline sample quotes", () => {
      const { frontmatter, body } = readFixture("arbio", "identity/typography.md");
      const parsed = parseTypographyFile(body, frontmatter);

      expect(parsed.title).toBe("Typography");
      expect(parsed.roles).toHaveLength(3);
      expect(parsed.roles[0]).toMatchObject({
        role: "Headlines",
        fontFamily: "Haas Grotesk Display",
        cssFamily: "Haas Grot Disp",
        classification: "display",
      });
      expect(parsed.roles[1]).toMatchObject({
        role: "Body and UI",
        fontFamily: "Inter",
        cssFamily: "Inter Variable",
        classification: "sans",
      });
      expect(parsed.roles[2]).toMatchObject({
        role: "Numbers, labels and eyebrows",
        fontFamily: "Monument Grotesk Mono",
        classification: "mono",
      });
      expect(parsed.sampleQuotes).toContain("Arriving, not just staying.");
      expect(parsed.sampleQuotes).toContain("Less effort. More transparency.");
      expect(parsed.rules).toHaveLength(2);
    });

    it("parses telli typography roles (**Font**: Role) and Rules", () => {
      const { frontmatter, body } = readFixture("telli", "identity/typography.md");
      const parsed = parseTypographyFile(body, frontmatter);

      expect(parsed.roles).toHaveLength(3);
      expect(parsed.roles[0].fontFamily).toBe("ABC Diatype");
      expect(parsed.roles[1]).toMatchObject({
        fontFamily: "Tiempos Text",
        classification: "serif",
      });
      expect(parsed.roles[2].fontFamily).toBe("Inter");
      expect(parsed.rules).toHaveLength(8);
    });
  });

  describe("parseLogoFile & parseImageryFile", () => {
    it("parses Arbio and telli logo assets with smart light/dark preview defaults", () => {
      const arbio = readFixture("arbio", "identity/logo.md");
      const parsedArbio = parseLogoFile(arbio.body, "arbio", [], arbio.frontmatter);
      expect(parsedArbio.assets).toHaveLength(1);
      expect(parsedArbio.assets[0]).toMatchObject({
        alt: "Arbio wordmark",
        rawPath: "assets/logo/arbio-wordmark.svg",
        url: "/api/brands/arbio/assets/logo/arbio-wordmark.svg",
        defaultSurface: "light",
      });
      expect(parsedArbio.rules).toHaveLength(4);

      const telli = readFixture("telli", "identity/logo.md");
      const parsedTelli = parseLogoFile(telli.body, "telli", [], telli.frontmatter);
      expect(parsedTelli.assets).toHaveLength(7);
      const lightLogo = parsedTelli.assets.find((a) => a.alt === "telli-logo-light");
      const darkLogo = parsedTelli.assets.find((a) => a.alt === "telli-logo-dark");
      expect(lightLogo?.defaultSurface).toBe("dark");
      expect(darkLogo?.defaultSurface).toBe("light");
      expect(parsedTelli.rules).toHaveLength(6);
    });

    it("surfaces non-logo Brand image Assets in telli imagery gallery without duplicates", () => {
      const telli = readFixture("telli", "identity/imagery.md");
      const brandAssets: AssetMeta[] = [
        { path: "assets/logo/telli-logo-dark.svg" },
        { path: "assets/brandbook/illustration-bench-on-the-ridge.png.640.dd2b55eca3a8.webp" },
        { path: "assets/brandbook/illustration-hilltop-conversation.jpg.640.af9c614db060.webp" },
      ];
      const parsed = parseImageryFile(telli.body, "telli", brandAssets, telli.frontmatter);

      expect(parsed.assets).toHaveLength(2);
      expect(parsed.assets[0].url).toBe(
        "/api/brands/telli/assets/brandbook/illustration-bench-on-the-ridge.png.640.dd2b55eca3a8.webp",
      );
      expect(parsed.assets[0].caption).toBe("Illustration bench on the ridge");
      expect(parsed.rules).toHaveLength(5);
    });
  });

  describe("parseReadmeFile", () => {
    it("parses Arbio README into hero, one-liner, clickable navigation cards, and Always guardrails", () => {
      const { frontmatter, body } = readFixture("arbio", "README.md");
      const availablePaths = [
        "README.md",
        "identity/colors.md",
        "identity/typography.md",
        "identity/logo.md",
        "identity/imagery.md",
        "voice/tone.md",
        "voice/values.md",
        "direction/now.md",
        "references/aesop.md",
        "references/airbnb.md",
        "skills/arbio-tiktok/SKILL.md",
        "skills/arbio-linkedin/SKILL.md",
      ];
      const parsed = parseReadmeFile(body, availablePaths, frontmatter);

      expect(parsed.title).toBe("Arbio");
      expect(parsed.intro).toContain("AI-native property management platform");
      expect(parsed.oneLiner).toBe("AI in the background. People in the foreground.");
      expect(parsed.whereToLook).toHaveLength(5);
      expect(parsed.whereToLook[0].matchedPaths).toEqual([
        "identity/colors.md",
        "identity/typography.md",
        "identity/logo.md",
        "identity/imagery.md",
      ]);
      expect(parsed.whereToLook[3].matchedPaths).toEqual(["references/aesop.md", "references/airbnb.md"]);
      expect(parsed.whereToLook[4].matchedPaths).toEqual([
        "skills/arbio-tiktok/SKILL.md",
        "skills/arbio-linkedin/SKILL.md",
      ]);
      expect(parsed.always).toHaveLength(3);
    });

    it("parses telli README cleanly", () => {
      const { frontmatter, body } = readFixture("telli", "README.md");
      const parsed = parseReadmeFile(
        body,
        ["README.md", "identity/colors.md", "identity/typography.md", "identity/logo.md", "identity/imagery.md", "voice/tone.md", "voice/values.md"],
        frontmatter,
      );
      expect(parsed.title).toBe("telli");
      expect(parsed.oneLiner).toBe("A world where every interaction is worth having.");
      expect(parsed.oneLinerSources[0]).toEqual({ kind: "brandbook", detail: "brand.telli.com/story" });
      expect(parsed.whereToLook).toHaveLength(6);
      expect(parsed.whereToLook[0].primaryPath).toBe("identity/colors.md");
    });
  });

  describe("extractConflicts, Confidence & Source labels", () => {
    it("extracts conflicts from frontmatter, inline markers, and ## Conflicts sections", () => {
      const body = [
        "# Imagery",
        "",
        "- Never show guests' faces. [src: slack:#brand] [conflict: Instagram posts show smiling guests vs Slack rule says no faces]",
        "",
        "## Conflicts",
        "",
        "- Alcohol in lifestyle shots: TikTok shows prosecco toast vs Head of Brand says no alcohol [src: tiktok:@arbio.living] [src: human:Head of Brand]",
      ].join("\n");

      const conflicts = extractConflicts(body, {
        conflicts: "Headline casing: Website uses sentence case vs Instagram uses lowercase",
      });

      expect(conflicts).toHaveLength(3);
      expect(conflicts[0].options).toEqual(["Headline casing: Website uses sentence case", "Instagram uses lowercase"]);
      expect(conflicts[1].options).toEqual(["Instagram posts show smiling guests", "Slack rule says no faces"]);
      expect(conflicts[2].title).toBe("Alcohol in lifestyle shots");
      expect(conflicts[2].sources).toHaveLength(2);

      // Conflicts section is excluded from generic markdown blocks so it doesn't render twice
      const blocks = parseMarkdownBlocks(body, "medium");
      expect(blocks.some((b) => b.type === "heading" && b.text === "Conflicts")).toBe(false);
    });

    it("infers rule confidence and formats concise source labels", () => {
      expect(inferRuleConfidence([{ kind: "brandbook", detail: "brand.telli.com" }], "medium")).toBe("high");
      expect(inferRuleConfidence([{ kind: "human", detail: "Head of Brand" }], "low")).toBe("high");
      expect(inferRuleConfidence([{ kind: "instagram", detail: "@arbio.living" }], "high")).toBe("medium");
      expect(inferRuleConfidence([{ kind: "tiktok", detail: "@arbio.living" }], "low")).toBe("low");

      expect(
        formatSourceLabel({ kind: "css", detail: "https://arbio.com/dist/assets/main-BEICXDXW.css" }),
      ).toMatchObject({
        label: "main-BEICXDXW.css",
        href: "https://arbio.com/dist/assets/main-BEICXDXW.css",
      });
      expect(
        formatSourceLabel({ kind: "brandbook", detail: "brand.telli.com/colors" }),
      ).toMatchObject({
        label: "brand.telli.com/colors",
        href: "https://brand.telli.com/colors",
      });
      const humanLabel = formatSourceLabel({ kind: "human", detail: "Head of Brand" });
      expect(humanLabel.label).toBe("Head of Brand");
      expect(humanLabel.href).toBeUndefined();
    });
  });

  describe("review edge cases", () => {
    it("treats lines that only look like headings or fences as content and terminates", () => {
      const body = ["Intro", "#DDF299 is the accent", "#brand", "##### Deep heading", '```ts title="foo"', "const a = 1;", "```", "Tail"].join("\n");
      const blocks = parseMarkdownBlocks(body);
      expect(blocks).toEqual([
        expect.objectContaining({ type: "paragraph", text: "Intro #DDF299 is the accent #brand" }),
        { type: "heading", level: 4, text: "Deep heading" },
        { type: "code", language: "ts", code: "const a = 1;" },
        expect.objectContaining({ type: "paragraph", text: "Tail" }),
      ]);
    });

    it("rejects data: URIs as Asset URLs", () => {
      expect(resolveAssetUrl("arbio", "data:image/svg+xml,<svg onload=alert(1)>")).toMatch(/^\/api\/brands\/arbio\/assets\//);
      expect(resolveAssetUrl("arbio", "DATA:text/html,<script>")).toMatch(/^\/api\/brands\/arbio\/assets\//);
    });

    it("matches * globs in Where to look and never throws", () => {
      const paths = ["README.md", "notes.md", "skills/arbio-tiktok/SKILL.md", "skills/arbio-ig/SKILL.md", "voice/tone.md"];
      const body = ["## Where to look", "", "- `skills/*/SKILL.md`: one per channel", "- `*.md`: top level", "- `voice/`: see https://arbio.com: tone"].join("\n");
      const parsed = parseReadmeFile(body, paths);
      expect(parsed.whereToLook[0].matchedPaths).toEqual(["skills/arbio-tiktok/SKILL.md", "skills/arbio-ig/SKILL.md"]);
      expect(parsed.whereToLook[1].matchedPaths).toEqual(["README.md", "notes.md"]);
      expect(parsed.whereToLook[2].description).toBe("see https://arbio.com: tone");
    });

    it("reads README Confidence from the File instead of hardcoding high", () => {
      const parsed = parseReadmeFile("# Brand\n\nWe are calm. [src: instagram:@x]", [], { confidence: "low" });
      expect(parsed.introConfidence).toBe("low");
    });

    it("ends the Rules section at the next ## heading", () => {
      const body = ["# Colours", "## Rules", "- Use Night. [src: human:Head]", "## Notes", "- Just a note"].join("\n");
      const parsed = parseColorsFile(body);
      expect(parsed.rules.map((r) => r.text)).toEqual(["Use Night."]);
      expect(parsed.remainingBlocks).toContainEqual(expect.objectContaining({ type: "list" }));
    });

    it("deduplicates logo Asset paths", () => {
      const body = "# Logo\n\n![a](assets/logo/a.svg)\n![a again](./assets/logo/a.svg)";
      expect(parseLogoFile(body, "arbio").assets).toHaveLength(1);
    });

    it("keeps Conflict resolution sections and ignores fenced code when extracting Conflicts", () => {
      const body = [
        "## Conflict resolution",
        "Ask the Head of Brand.",
        "```",
        "- example [conflict: not real]",
        "```",
        "- Tone [conflict: casual vs formal] and [conflict: emoji vs none]",
      ].join("\n");
      const conflicts = extractConflicts(body, {});
      expect(conflicts.map((c) => c.description)).toEqual(["casual vs formal", "emoji vs none"]);
      expect(new Set(conflicts.map((c) => c.id)).size).toBe(2);
      expect(parseMarkdownBlocks(body)[0]).toEqual({ type: "heading", level: 2, text: "Conflict resolution" });
    });
  });
});
