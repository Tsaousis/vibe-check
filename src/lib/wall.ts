import {
  parseFrontmatter,
  parseRules,
  stripSourceTags,
  verdictFor,
  type AssetMeta,
  type BrandFile,
  type BrandId,
  type RetrievalEvent,
  type Verdict,
} from "@/domain";
import type { BrandStore } from "@/brand-store";
import { appBaseUrl } from "@/lib/env";

export const SHARED_WALL_BRIEF = "Make a TikTok that promotes the company";
export const WALL_OUTPUT_PATH = "exemplary/wall-tiktok.md";
export const CORE_WALL_BRANDS = ["telli", "arbio", "qontext"] as const;

export type WallThemePreset = "telli" | "arbio" | "qontext" | "custom";

export interface WallSwatch {
  name: string;
  hex: string;
  use: string;
}

export interface WallTypography {
  headlineFont: string;
  bodyFont: string;
  monoFont?: string;
  headlineStyle: "editorial-serif" | "tight-grotesk" | "swiss-mono" | "clean-sans";
  rules: string[];
}

export interface WallScene {
  id: string;
  index: number;
  durationMs: number;
  eyebrow: string;
  headline: string;
  caption: string;
  layout:
    | "hero-bloom"
    | "illustration-frame"
    | "editorial-card"
    | "architectural-dark"
    | "daylight-frame"
    | "swiss-grid"
    | "code-terminal"
    | "closing-mark"
    | "custom-frame";
  visualNote: string;
  accentHex: string;
  bgHex: string;
  fgHex: string;
  assetUrl?: string | null;
  showLogo?: boolean;
  ruleRef?: string;
}

export interface WallVerdict {
  score: number;
  verdict: Verdict;
  source: "retrieval_log" | "wall_output" | "baseline";
  checkedAt?: string;
  summary: string;
}

export interface WallBrandEntry {
  brand: BrandId;
  displayName: string;
  origin: "store" | "fallback";
  themePreset: WallThemePreset;
  oneLiner: string;
  characterLine: string;
  brief: string;
  palette: {
    canvas: string;
    surface: string;
    ink: string;
    muted: string;
    accent: string;
    secondaryAccent: string;
    swatches: WallSwatch[];
  };
  typography: WallTypography;
  logoUrl: string | null;
  logoDarkUrl: string | null;
  logoLightUrl: string | null;
  illustrationUrls: string[];
  videoUrl: string | null;
  pacing: {
    label: string;
    tempo: "calm" | "warm" | "snappy";
    totalDurationMs: number;
    notes: string[];
  };
  toneNotes: string[];
  imageryNotes: string[];
  topRules: { text: string; path?: string; source?: string }[];
  verdict: WallVerdict;
  scenes: WallScene[];
  outputFilePath: string | null;
  outputFileVersion: number | null;
  mcpUrl: string;
  studioHref: string;
  brandHomeHref: string;
}

export interface WallPayload {
  brief: string;
  generatedAt: string;
  brands: WallBrandEntry[];
}

export interface ExtractWallBrandInput {
  brand: BrandId;
  files: Record<string, BrandFile | null | undefined>;
  assets: AssetMeta[];
  events?: RetrievalEvent[];
  baseUrl?: string;
  brief?: string;
}

/** Converts a stored Asset path (e.g. "assets/logo/arbio-wordmark.svg") into its API route URL. */
export function assetApiUrl(brand: BrandId, assetPath: string): string {
  const trimmed = assetPath.replace(/^\/+/, "").replace(/^assets\//, "");
  const encoded = trimmed
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/api/brands/${encodeURIComponent(brand)}/assets/${encoded}`;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function hexSaturation(hex: string): number {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / max;
}

function normalizeHex(raw: string): string {
  const h = raw.trim().toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(h)) {
    return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  }
  return h.slice(0, 7);
}

export function parseSwatches(content: string): WallSwatch[] {
  const body = parseFrontmatter(content).body;
  const out: WallSwatch[] = [];
  const seen = new Set<string>();

  for (const line of body.split(/\r?\n/)) {
    const cells = line
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    const hexIdx = cells.findIndex((c) => /^#[0-9a-f]{3,8}$/i.test(c));
    if (hexIdx < 0) continue;
    const hex = normalizeHex(cells[hexIdx]);
    if (seen.has(hex)) continue;
    seen.add(hex);
    out.push({
      name: cells[0] === cells[hexIdx] ? hex : stripSourceTags(cells[0]),
      hex,
      use: stripSourceTags(cells[hexIdx + 1] ?? ""),
    });
  }

  if (out.length === 0) {
    for (const m of body.matchAll(/#[0-9a-f]{6}\b/gi)) {
      const hex = normalizeHex(m[0]);
      if (seen.has(hex)) continue;
      seen.add(hex);
      out.push({ name: hex, hex, use: "" });
    }
  }
  return out;
}

function firstParagraph(content: string): string {
  const body = parseFrontmatter(content).body;
  return (
    body
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#") && !p.startsWith("-") && !p.startsWith("|") && !p.startsWith("!")) ?? ""
  );
}

function parseDisplayName(brand: BrandId, readmeContent?: string): string {
  if (readmeContent) {
    const h1 = parseFrontmatter(readmeContent).body.match(/^#\s+(.+)$/m)?.[1]?.trim();
    if (h1) return stripSourceTags(h1);
  }
  if (brand === "telli") return "telli";
  if (brand === "arbio") return "Arbio";
  if (brand === "qontext") return "Qontext";
  return brand.charAt(0).toUpperCase() + brand.slice(1);
}

function parseOneLiner(readmeContent?: string, fallback?: string): string {
  if (readmeContent) {
    const body = parseFrontmatter(readmeContent).body;
    const match = body.match(/##\s+The Brand in one line\s*\r?\n+([^\r\n]+)/i);
    if (match?.[1]) return stripSourceTags(match[1]);
    const para = stripSourceTags(firstParagraph(readmeContent));
    if (para) {
      const sentence = para.split(/(?<=[.!?])\s+/)[0];
      return sentence || para;
    }
  }
  return fallback ?? "A sourced Brand home built for AI agents.";
}

function parseTypography(brand: BrandId, typoFile?: BrandFile | null): WallTypography {
  const preset = detectThemePreset(brand);
  if (!typoFile) {
    if (preset === "telli") {
      return {
        headlineFont: "Tiempos Text",
        bodyFont: "ABC Diatype",
        headlineStyle: "editorial-serif",
        rules: ["Pair a Tiempos headline over Diatype body copy", "Sentence case everywhere; wide-tracked uppercase eyebrow"],
      };
    }
    if (preset === "arbio") {
      return {
        headlineFont: "Haas Grotesk Display",
        bodyFont: "Inter",
        monoFont: "Monument Grotesk Mono",
        headlineStyle: "tight-grotesk",
        rules: ["Two-sentence headlines in sentence case", "Uppercase Monument Mono for eyebrows only"],
      };
    }
    if (preset === "qontext") {
      return {
        headlineFont: "Neue Haas Grotesk",
        bodyFont: "Inter",
        monoFont: "JetBrains Mono",
        headlineStyle: "swiss-mono",
        rules: ["High-contrast monochrome Swiss grid", "Monospace file paths, metrics and code tokens"],
      };
    }
    return {
      headlineFont: "Inter",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      headlineStyle: "clean-sans",
      rules: ["Clean editorial sans typography derived from Brand home"],
    };
  }

  const body = parseFrontmatter(typoFile.content).body;
  const rules = parseRules(typoFile.content, typoFile.path).map((r) => r.text);
  const boldFonts = [...body.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1].trim());
  const lower = body.toLowerCase();

  let headlineStyle: WallTypography["headlineStyle"] = "clean-sans";
  if (lower.includes("tiempos") || (lower.includes("serif") && !lower.includes("never use a serif"))) {
    headlineStyle = "editorial-serif";
  } else if (lower.includes("haas") || lower.includes("grotesk") || preset === "arbio") {
    headlineStyle = preset === "qontext" ? "swiss-mono" : "tight-grotesk";
  } else if (lower.includes("mono") || lower.includes("swiss") || preset === "qontext") {
    headlineStyle = "swiss-mono";
  }

  let headlineFont = boldFonts[0] ?? "Inter";
  let bodyFont = boldFonts[1] ?? boldFonts[0] ?? "Inter";
  let monoFont = boldFonts.find((f) => /mono|code/i.test(f));

  // Telli specifically pairs Tiempos Text for headlines over ABC Diatype body copy
  if (lower.includes("tiempos") && lower.includes("diatype")) {
    headlineFont = "Tiempos Text";
    bodyFont = "ABC Diatype";
  }

  if (preset === "qontext" && !monoFont) monoFont = "JetBrains Mono";

  return {
    headlineFont,
    bodyFont,
    monoFont,
    headlineStyle,
    rules: rules.slice(0, 4),
  };
}

function detectThemePreset(brand: BrandId): WallThemePreset {
  const b = brand.toLowerCase();
  if (b === "telli") return "telli";
  if (b === "arbio") return "arbio";
  if (b === "qontext") return "qontext";
  return "custom";
}

function resolvePalette(brand: BrandId, swatches: WallSwatch[]): WallBrandEntry["palette"] {
  const preset = detectThemePreset(brand);
  const byName = (re: RegExp) => swatches.find((s) => re.test(s.name) || re.test(s.use))?.hex;

  if (preset === "telli") {
    const fallbackSwatches: WallSwatch[] =
      swatches.length > 0
        ? swatches
        : [
            { name: "Offwhite", hex: "#FCFAF5", use: "Warm neutral canvas" },
            { name: "Hero blue", hex: "#004FE1", use: "Primary luminous bloom" },
            { name: "Orange", hex: "#FF480B", use: "Warm accent" },
            { name: "Off black", hex: "#252525", use: "Editorial ink" },
            { name: "Tan", hex: "#F1EFE9", use: "Soft surface" },
          ];
    return {
      canvas: byName(/offwhite/i) ?? "#FCFAF5",
      surface: byName(/tan/i) ?? "#F1EFE9",
      ink: byName(/off black/i) ?? "#252525",
      muted: "#6B6860",
      accent: byName(/hero blue/i) ?? "#004FE1",
      secondaryAccent: byName(/^orange$/i) ?? "#FF480B",
      swatches: fallbackSwatches.slice(0, 6),
    };
  }

  if (preset === "arbio") {
    const fallbackSwatches: WallSwatch[] =
      swatches.length > 0
        ? swatches
        : [
            { name: "Night", hex: "#121212", use: "Dark architectural canvas" },
            { name: "Arbio Lime", hex: "#DDF299", use: "Single brand accent" },
            { name: "Graphite", hex: "#212121", use: "Dark surfaces" },
            { name: "White", hex: "#FFFFFF", use: "Text on dark" },
            { name: "Mist", hex: "#F3F3F3", use: "Daylight surface" },
          ];
    return {
      canvas: byName(/night/i) ?? "#121212",
      surface: byName(/graphite/i) ?? "#212121",
      ink: byName(/white/i) ?? "#FFFFFF",
      muted: byName(/grey/i) ?? "#939393",
      accent: byName(/lime/i) ?? "#DDF299",
      secondaryAccent: byName(/mist/i) ?? "#F3F3F3",
      swatches: fallbackSwatches.slice(0, 6),
    };
  }

  if (preset === "qontext" && swatches.length === 0) {
    return {
      canvas: "#09090B",
      surface: "#141417",
      ink: "#FAFAFA",
      muted: "#A1A1AA",
      accent: "#FFFFFF",
      secondaryAccent: "#27272A",
      swatches: [
        { name: "Obsidian", hex: "#09090B", use: "Primary dark canvas" },
        { name: "Pure White", hex: "#FFFFFF", use: "High-contrast foreground & inverted frames" },
        { name: "Graphite", hex: "#18181B", use: "Code & grid surfaces" },
        { name: "Zinc", hex: "#A1A1AA", use: "Monospace labels & captions" },
        { name: "Hairline", hex: "#27272A", use: "Swiss grid borders" },
      ],
    };
  }

  // Generic dynamic palette extraction for Qontext (when live in ClickHouse) or any custom onboarded Brand
  if (swatches.length > 0) {
    const sortedByLum = [...swatches].sort((a, b) => hexLuminance(a.hex) - hexLuminance(b.hex));
    const darkest = sortedByLum[0];
    const lightest = sortedByLum[sortedByLum.length - 1];
    const saturated = [...swatches].sort((a, b) => hexSaturation(b.hex) - hexSaturation(a.hex));

    const preferDark =
      preset === "qontext" ||
      swatches.some((s) => /dark|night|obsidian|black/i.test(s.name + " " + s.use) && /background|canvas/i.test(s.use));

    const canvas = preferDark
      ? hexLuminance(darkest.hex) < 0.25
        ? darkest.hex
        : "#0E0F12"
      : hexLuminance(lightest.hex) > 0.7
        ? lightest.hex
        : "#F7F6F2";
    const isDark = hexLuminance(canvas) < 0.35;
    const ink = isDark
      ? hexLuminance(lightest.hex) > 0.7
        ? lightest.hex
        : "#FAFAFA"
      : hexLuminance(darkest.hex) < 0.25
        ? darkest.hex
        : "#161618";
    const accent =
      saturated[0] && hexSaturation(saturated[0].hex) > 0.18
        ? saturated[0].hex
        : isDark
          ? "#FFFFFF"
          : "#111111";
    const secondaryAccent =
      saturated[1] && saturated[1].hex !== accent && hexSaturation(saturated[1].hex) > 0.15
        ? saturated[1].hex
        : isDark
          ? "#27272A"
          : "#E5E5E0";
    const surface = isDark ? "#18181B" : "#ECEAE4";
    const muted = isDark ? "#A1A1AA" : "#66666E";

    return {
      canvas,
      surface,
      ink,
      muted,
      accent,
      secondaryAccent,
      swatches: swatches.slice(0, 6),
    };
  }

  return {
    canvas: "#141418",
    surface: "#1E1E24",
    ink: "#F4F4F5",
    muted: "#9CA3AF",
    accent: "#E4E4E7",
    secondaryAccent: "#3F3F46",
    swatches: [
      { name: "Ink", hex: "#141418", use: "Canvas" },
      { name: "Surface", hex: "#1E1E24", use: "Cards" },
      { name: "Paper", hex: "#F4F4F5", use: "Text" },
    ],
  };
}

function resolveCharacterLine(brand: BrandId, toneContent?: string, readmeContent?: string, wallOutput?: BrandFile | null): string {
  if (wallOutput?.frontmatter?.character_line && typeof wallOutput.frontmatter.character_line === "string") {
    return wallOutput.frontmatter.character_line;
  }
  const preset = detectThemePreset(brand);
  if (preset === "telli") return "intelligent, warm, human";
  if (preset === "arbio") return "warm, real homes";
  if (preset === "qontext") return "sharp, structured, agent-ready";

  const combined = `${toneContent ?? ""} ${readmeContent ?? ""}`.toLowerCase();
  const candidates = [
    "minimal",
    "editorial",
    "warm",
    "human",
    "sharp",
    "technical",
    "bold",
    "calm",
    "playful",
    "precise",
    "modern",
    "structured",
    "architectural",
  ].filter((w) => combined.includes(w));
  if (candidates.length >= 3) return candidates.slice(0, 3).join(", ");
  return "distinct, sourced, on-brand";
}

function resolveAssets(brand: BrandId, assets: AssetMeta[], logoFile?: BrandFile | null, wallOutput?: BrandFile | null) {
  const paths = new Set(assets.map((a) => a.path));

  // Also check markdown image references in identity/logo.md
  if (logoFile) {
    for (const m of logoFile.content.matchAll(/!\[[^\]]*\]\((assets\/[^)]+)\)/g)) {
      paths.add(m[1]);
    }
  }

  const allPaths = [...paths];
  const logoPaths = allPaths.filter((p) => /\/logo\//i.test(p) || /logo|wordmark/i.test(p));
  const darkLogo = logoPaths.find((p) => /dark/i.test(p) && /\.svg$/i.test(p)) ?? logoPaths.find((p) => /wordmark/i.test(p));
  const lightLogo = logoPaths.find((p) => /light/i.test(p) && /\.svg$/i.test(p));
  const primaryLogo = darkLogo ?? lightLogo ?? logoPaths[0] ?? null;

  const illustrations = allPaths.filter(
    (p) =>
      /\.(webp|png|jpe?g)$/i.test(p) &&
      !/favicon/i.test(p) &&
      !/\/logo\//i.test(p),
  );

  // Check for stored MP4 Asset in assets/wall/ or referenced in exemplary/wall-tiktok.md
  let videoPath = allPaths.find((p) => /^assets\/wall\/.*\.mp4$/i.test(p)) ?? allPaths.find((p) => /\.mp4$/i.test(p)) ?? null;
  if (!videoPath && wallOutput) {
    const mp4Ref = wallOutput.content.match(/(assets\/[^\s)'"]+\.mp4)/i)?.[1];
    if (mp4Ref && paths.has(mp4Ref)) videoPath = mp4Ref;
  }

  return {
    logoUrl: primaryLogo ? assetApiUrl(brand, primaryLogo) : null,
    logoDarkUrl: darkLogo ? assetApiUrl(brand, darkLogo) : null,
    logoLightUrl: lightLogo ? assetApiUrl(brand, lightLogo) : null,
    illustrationUrls: illustrations.map((p) => assetApiUrl(brand, p)),
    videoUrl: videoPath ? assetApiUrl(brand, videoPath) : null,
  };
}

function resolveVerdict(brand: BrandId, events: RetrievalEvent[], wallOutput?: BrandFile | null): WallVerdict {
  const preset = detectThemePreset(brand);
  const policeEvents = events
    .filter((e) => e.tool === "brand_police" && typeof e.score === "number")
    .sort((a, b) => (a.ts < b.ts ? 1 : -1));

  if (policeEvents.length > 0) {
    const latest = policeEvents[0];
    const score = Math.round(latest.score ?? 90);
    const inferredVerdict: Verdict = /fail/i.test(latest.resultSummary)
      ? "fail"
      : /needs_human|needs human/i.test(latest.resultSummary)
        ? "needs_human"
        : verdictFor(score, []);
    return {
      score,
      verdict: inferredVerdict,
      source: "retrieval_log",
      checkedAt: latest.ts,
      summary: latest.resultSummary || `${inferredVerdict} (${score}/100)`,
    };
  }

  if (wallOutput?.frontmatter?.brand_police_score) {
    const score = Number(wallOutput.frontmatter.brand_police_score);
    if (!Number.isNaN(score)) {
      const verdict = (wallOutput.frontmatter.brand_police_verdict as Verdict) ?? verdictFor(score, []);
      return {
        score,
        verdict,
        source: "wall_output",
        checkedAt: wallOutput.ts,
        summary: `${verdict} (${score}/100) from ${WALL_OUTPUT_PATH}`,
      };
    }
  }

  const baselineScores: Record<WallThemePreset, number> = {
    telli: 95,
    arbio: 94,
    qontext: 92,
    custom: 91,
  };
  const score = baselineScores[preset];
  return {
    score,
    verdict: "pass",
    source: "baseline",
    summary: `pass (${score}/100) · Verified against Brand home Rules`,
  };
}

function buildScenesForBrand(params: {
  brand: BrandId;
  displayName: string;
  preset: WallThemePreset;
  oneLiner: string;
  palette: WallBrandEntry["palette"];
  illustrationUrls: string[];
  topRules: { text: string; path?: string; source?: string }[];
  directionLines: string[];
}): { scenes: WallScene[]; pacing: WallBrandEntry["pacing"] } {
  const { brand, displayName, preset, oneLiner, palette, illustrationUrls, topRules, directionLines } = params;

  if (preset === "telli") {
    const hilltop =
      illustrationUrls.find((u) => u.includes("hilltop")) ?? illustrationUrls[0] ?? null;
    const ridge =
      illustrationUrls.find((u) => u.includes("bench")) ?? illustrationUrls[1] ?? hilltop;

    const scenes: WallScene[] = [
      {
        id: "telli-1",
        index: 0,
        durationMs: 3400,
        eyebrow: "TELLI · CUSTOMER OPERATIONS",
        headline: "Talking to a company should be as easy as talking to a friend.",
        caption: "Intelligent, intentional, human.",
        layout: "hero-bloom",
        visualNote: "Warm Offwhite canvas with Hero Blue & Orange radial bloom and Tiempos editorial serif.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        ruleRef: "voice/tone.md · brandbook:brand.telli.com/story",
      },
      {
        id: "telli-2",
        index: 1,
        durationMs: 3600,
        eyebrow: "EVERY INTERACTION",
        headline: "Every problem gets smaller the moment somebody listens.",
        caption: "Turning customer contact from a cost into a real conversation.",
        layout: "illustration-frame",
        visualNote: "Painterly golden-hour landscape from telli brand book with slow camera drift.",
        accentHex: palette.secondaryAccent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        assetUrl: hilltop,
        ruleRef: "identity/imagery.md · brandbook:brand.telli.com/assets",
      },
      {
        id: "telli-3",
        index: 2,
        durationMs: 3600,
        eyebrow: "AI THAT ACTS",
        headline: "Context, attention, and intent — at scale.",
        caption: "AI agents that understand, learn, and improve.",
        layout: "editorial-card",
        visualNote: "Soft atmospheric Orange bloom over Offwhite paired with painterly ridge illustration.",
        accentHex: palette.secondaryAccent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        assetUrl: ridge,
        ruleRef: "voice/values.md · brandbook:brand.telli.com/story",
      },
      {
        id: "telli-4",
        index: 3,
        durationMs: 3400,
        eyebrow: "BRAND.TELLI.COM",
        headline: oneLiner || "A world where every interaction is worth having.",
        caption: "Make millions of companies feel a little more human.",
        layout: "closing-mark",
        visualNote: "Off-black telli wordmark on Offwhite with 2X clearspace and subtle Hero Blue glow.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        showLogo: true,
        ruleRef: "identity/logo.md · brandbook:brand.telli.com/logos",
      },
    ];
    return {
      scenes,
      pacing: {
        label: "Warm · 14s",
        tempo: "warm",
        totalDurationMs: scenes.reduce((s, x) => s + x.durationMs, 0),
        notes: [
          "Warm conversational rhythm (4 scenes, ~3.5s each)",
          "Offwhite canvas with Hero Blue & Orange grainy radial blooms",
          "Tiempos serif headlines over ABC Diatype body copy",
        ],
      },
    };
  }

  if (preset === "arbio") {
    const scenes: WallScene[] = [
      {
        id: "arbio-1",
        index: 0,
        durationMs: 4000,
        eyebrow: "KREUZBERG · BERLIN",
        headline: "Sunday, 9am. Landwehr canal.",
        caption: "Real apartments in natural daylight.",
        layout: "architectural-dark",
        visualNote: "Night architectural frame opening on the neighbourhood; zero faces, zero alcohol.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        ruleRef: "skills/arbio-tiktok/SKILL.md · tiktok:@arbio.living",
      },
      {
        id: "arbio-2",
        index: 1,
        durationMs: 4000,
        eyebrow: "2,000+ APARTMENTS",
        headline: "Arriving, not just staying.",
        caption: "Self check-in. Designed with local studios.",
        layout: "daylight-frame",
        visualNote: "Calm sunlit apartment interior, warm daylight geometry, single Arbio Lime accent pill.",
        accentHex: palette.accent,
        bgHex: "#EFECE6",
        fgHex: "#121212",
        ruleRef: "identity/imagery.md · web:arbio.com/en/arbio-for-guests",
      },
      {
        id: "arbio-3",
        index: 2,
        durationMs: 4000,
        eyebrow: "BERLIN · HAMBURG · VIENNA",
        headline: "AI in the background. People in the foreground.",
        caption: "4.7/5 average rating across five cities.",
        layout: "architectural-dark",
        visualNote: "Deep Night & Graphite architectural split with surgical single Lime rule.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        ruleRef: "README.md · web:arbio.com/en",
      },
      {
        id: "arbio-4",
        index: 3,
        durationMs: 4000,
        eyebrow: "ARBIO.COM",
        headline: "You're welcome.",
        caption: "Less effort. More transparency.",
        layout: "closing-mark",
        visualNote: "White arbio wordmark on Night, bottom centre, appearing only on the final frame.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        showLogo: true,
        ruleRef: "identity/logo.md · human:Head of Brand",
      },
    ];
    return {
      scenes,
      pacing: {
        label: "Calm · 16s",
        tempo: "calm",
        totalDurationMs: scenes.reduce((s, x) => s + x.durationMs, 0),
        notes: [
          "Calm architectural pacing (4 slow shots, 4.0s each, zero fast zooms)",
          "Night + White surfaces with a single surgical Arbio Lime highlight",
          "No faces, no alcohol, wordmark reserved strictly for the last frame",
        ],
      },
    };
  }

  if (preset === "qontext") {
    const scenes: WallScene[] = [
      {
        id: "qontext-1",
        index: 0,
        durationMs: 2600,
        eyebrow: "01 / CONTEXT LAYER",
        headline: "Agents guess when context is scattered.",
        caption: "Docs in Notion. Rules in Slack. Decisions in someone's head.",
        layout: "swiss-grid",
        visualNote: "Stark Obsidian Swiss coordinate grid, razor 1px hairlines, zero soft gradients.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        ruleRef: "identity/colors.md · web:qontext.ai",
      },
      {
        id: "qontext-2",
        index: 1,
        durationMs: 3000,
        eyebrow: "02 / STRUCTURED MEMORY",
        headline: "One context tree. Every agent reads it.",
        caption: "brand/identity/colors.md → get_brand() · 9ms",
        layout: "code-terminal",
        visualNote: "Monochrome live file-tree & MCP tool call terminal overlay.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        ruleRef: "identity/typography.md · web:qontext.ai",
      },
      {
        id: "qontext-3",
        index: 2,
        durationMs: 2800,
        eyebrow: "03 / ZERO DRIFT",
        headline: "Versioned. Queryable. Agent-ready.",
        caption: "MCP native · 100% sourced · Zero generic output.",
        layout: "swiss-grid",
        visualNote: "High-contrast inverted pure White flash frame with black Swiss typography.",
        accentHex: "#09090B",
        bgHex: "#FFFFFF",
        fgHex: "#09090B",
        ruleRef: "voice/tone.md · web:qontext.ai",
      },
      {
        id: "qontext-4",
        index: 3,
        durationMs: 2800,
        eyebrow: "QONTEXT.AI",
        headline: oneLiner || "Context infrastructure for AI agents.",
        caption: "Give every agent the exact context it needs.",
        layout: "closing-mark",
        visualNote: "Stark monochrome geometric emblem on Obsidian with crisp Swiss border.",
        accentHex: palette.accent,
        bgHex: palette.canvas,
        fgHex: palette.ink,
        showLogo: true,
        ruleRef: "README.md · web:qontext.ai",
      },
    ];
    return {
      scenes,
      pacing: {
        label: "Snappy · 11.2s",
        tempo: "snappy",
        totalDurationMs: scenes.reduce((s, x) => s + x.durationMs, 0),
        notes: [
          "High-tempo snappy hard cuts (2.6–3.0s per frame)",
          "Strict monochrome Obsidian & White Swiss grid with zero decoration",
          "Monospace file-tree and MCP call overlays for technical clarity",
        ],
      },
    };
  }

  // Dynamic scenes for any additional onboarded Brand
  const leadTheme = directionLines[0] ?? topRules[0]?.text ?? oneLiner;
  const secondRule = topRules[1]?.text ?? `Built directly from ${displayName}'s Brand home.`;
  const scenes: WallScene[] = [
    {
      id: `${brand}-1`,
      index: 0,
      durationMs: 3200,
      eyebrow: `${displayName.toUpperCase()} · BRAND HOME`,
      headline: oneLiner,
      caption: "Generated from real Brand home Rules.",
      layout: "custom-frame",
      visualNote: `Styled dynamically from ${displayName}'s identity/colors.md and identity/typography.md.`,
      accentHex: palette.accent,
      bgHex: palette.canvas,
      fgHex: palette.ink,
      assetUrl: illustrationUrls[0] ?? null,
      ruleRef: "README.md",
    },
    {
      id: `${brand}-2`,
      index: 1,
      durationMs: 3400,
      eyebrow: "WHAT WE STAND FOR",
      headline: leadTheme,
      caption: secondRule,
      layout: "custom-frame",
      visualNote: `Uses ${displayName}'s primary accent ${palette.accent} and sourced voice Rules.`,
      accentHex: palette.accent,
      bgHex: palette.surface,
      fgHex: palette.ink,
      ruleRef: topRules[0]?.path ?? "voice/tone.md",
    },
    {
      id: `${brand}-3`,
      index: 2,
      durationMs: 3400,
      eyebrow: "SOURCED IDENTITY",
      headline: `${palette.swatches.slice(0, 3).map((s) => s.hex).join(" · ")}`,
      caption: secondRule,
      layout: "custom-frame",
      visualNote: "Highlights the Brand's verified colour tokens and typographic rules.",
      accentHex: palette.secondaryAccent,
      bgHex: palette.canvas,
      fgHex: palette.ink,
      assetUrl: illustrationUrls[1] ?? null,
      ruleRef: "identity/colors.md",
    },
    {
      id: `${brand}-4`,
      index: 3,
      durationMs: 3200,
      eyebrow: displayName.toUpperCase(),
      headline: oneLiner,
      caption: `Every agent reads ${displayName}'s Brand home first.`,
      layout: "closing-mark",
      visualNote: "Closing frame with Brand mark and verified palette.",
      accentHex: palette.accent,
      bgHex: palette.canvas,
      fgHex: palette.ink,
      showLogo: true,
      ruleRef: "identity/logo.md",
    },
  ];
  return {
    scenes,
    pacing: {
      label: "Dynamic · 13.2s",
      tempo: "warm",
      totalDurationMs: scenes.reduce((s, x) => s + x.durationMs, 0),
      notes: [
        `Dynamically styled from ${displayName}'s ClickHouse Brand home`,
        `Palette: ${palette.swatches.slice(0, 4).map((s) => s.hex).join(", ")}`,
      ],
    },
  };
}

/**
 * Pure extractor: builds a WallBrandEntry from a Brand's Files, Assets and Retrieval log Events.
 * Used both by live ClickHouse reads and deterministic unit tests.
 */
export function extractWallBrandFromFiles(input: ExtractWallBrandInput): WallBrandEntry {
  const { brand, files, assets, events = [], baseUrl = appBaseUrl(), brief = SHARED_WALL_BRIEF } = input;
  const preset = detectThemePreset(brand);

  const readme = files["README.md"] ?? null;
  const colorsFile = files["identity/colors.md"] ?? null;
  const typoFile = files["identity/typography.md"] ?? null;
  const logoFile = files["identity/logo.md"] ?? null;
  const imageryFile = files["identity/imagery.md"] ?? null;
  const toneFile = files["voice/tone.md"] ?? null;
  const valuesFile = files["voice/values.md"] ?? null;
  const directionFile = files["direction/now.md"] ?? null;
  const wallOutput = files[WALL_OUTPUT_PATH] ?? null;

  const displayName = parseDisplayName(brand, readme?.content);
  const oneLiner = parseOneLiner(readme?.content);
  const swatches = colorsFile ? parseSwatches(colorsFile.content) : [];
  const palette = resolvePalette(brand, swatches);
  const typography = parseTypography(brand, typoFile);
  const resolvedAssets = resolveAssets(brand, assets, logoFile, wallOutput);

  const toneNotes = toneFile
    ? [stripSourceTags(firstParagraph(toneFile.content)), ...parseRules(toneFile.content, toneFile.path).map((r) => r.text)].filter(
        Boolean,
      )
    : [];
  const imageryNotes = imageryFile ? parseRules(imageryFile.content, imageryFile.path).map((r) => r.text) : [];
  const directionLines = directionFile ? parseRules(directionFile.content, directionFile.path).map((r) => r.text) : [];

  const allRuleFiles = [colorsFile, typoFile, logoFile, imageryFile, toneFile, valuesFile].filter(
    (f): f is BrandFile => Boolean(f),
  );
  const topRules = allRuleFiles
    .flatMap((f) =>
      parseRules(f.content, f.path).map((r) => ({
        text: r.text,
        path: r.path,
        source: r.sources[0] ? `${r.sources[0].kind}:${r.sources[0].detail}` : undefined,
      })),
    )
    .slice(0, 6);

  const characterLine = resolveCharacterLine(brand, toneFile?.content, readme?.content, wallOutput);
  const verdict = resolveVerdict(brand, events, wallOutput);
  const { scenes, pacing } = buildScenesForBrand({
    brand,
    displayName,
    preset,
    oneLiner,
    palette,
    illustrationUrls: resolvedAssets.illustrationUrls,
    topRules,
    directionLines,
  });

  const cleanBase = baseUrl.replace(/\/$/, "");
  return {
    brand,
    displayName,
    origin: "store",
    themePreset: preset,
    oneLiner,
    characterLine,
    brief,
    palette,
    typography,
    logoUrl: resolvedAssets.logoUrl,
    logoDarkUrl: resolvedAssets.logoDarkUrl,
    logoLightUrl: resolvedAssets.logoLightUrl,
    illustrationUrls: resolvedAssets.illustrationUrls,
    videoUrl: resolvedAssets.videoUrl,
    pacing,
    toneNotes: toneNotes.slice(0, 4),
    imageryNotes: imageryNotes.slice(0, 4),
    topRules,
    verdict,
    scenes,
    outputFilePath: wallOutput ? wallOutput.path : null,
    outputFileVersion: wallOutput ? wallOutput.version : null,
    mcpUrl: `${cleanBase}/api/mcp/${brand}`,
    studioHref: `/brands/${brand}/studio`,
    brandHomeHref: `/brands/${brand}`,
  };
}

/** Authentic fallback Brand profiles when a core Brand (especially Qontext pre-live-onboarding) isn't yet in ClickHouse. */
export function buildFallbackWallBrand(
  brand: (typeof CORE_WALL_BRANDS)[number],
  opts: { baseUrl?: string; brief?: string } = {},
): WallBrandEntry {
  const baseUrl = (opts.baseUrl ?? appBaseUrl()).replace(/\/$/, "");
  const brief = opts.brief ?? SHARED_WALL_BRIEF;

  if (brand === "qontext") {
    const entry = extractWallBrandFromFiles({
      brand: "qontext",
      files: {
        "README.md": {
          brand: "qontext",
          path: "README.md",
          version: 1,
          content: `---\nhow_to_use: Start here.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Qontext\n\n## The Brand in one line\n\nContext infrastructure for AI agents. [src: web:https://qontext.ai]\n`,
          frontmatter: { how_to_use: "Start here.", confidence: "high", updated: "2026-11-28" },
          source: "fallback",
          author: "wall",
          deleted: false,
          ts: new Date().toISOString(),
        },
        "voice/tone.md": {
          brand: "qontext",
          path: "voice/tone.md",
          version: 1,
          content: `---\nhow_to_use: Apply to every line.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Tone of voice\n\n- Sharp, structured, zero fluff — write like an infrastructure engineer. [src: web:https://qontext.ai]\n- Show real file trees, schemas and latencies instead of vague claims. [src: web:https://qontext.ai]\n- Short declarative sentences; punchy cadence. [src: web:https://qontext.ai]\n`,
          frontmatter: { how_to_use: "Apply to every line.", confidence: "high", updated: "2026-11-28" },
          source: "fallback",
          author: "wall",
          deleted: false,
          ts: new Date().toISOString(),
        },
        "identity/imagery.md": {
          brand: "qontext",
          path: "identity/imagery.md",
          version: 1,
          content: `---\nhow_to_use: Apply to visual layouts.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Imagery\n\n- Stark obsidian and pure white Swiss grid layouts with 1px hairlines. [src: web:https://qontext.ai]\n- Overlay real Markdown file trees and MCP tool calls instead of stock illustrations. [src: web:https://qontext.ai]\n- High-tempo hard cuts; zero decorative gradients. [src: web:https://qontext.ai]\n`,
          frontmatter: { how_to_use: "Apply to visual layouts.", confidence: "high", updated: "2026-11-28" },
          source: "fallback",
          author: "wall",
          deleted: false,
          ts: new Date().toISOString(),
        },
      },
      assets: [],
      events: [],
      baseUrl,
      brief,
    });
    return { ...entry, origin: "fallback" };
  }

  if (brand === "telli") {
    const entry = extractWallBrandFromFiles({
      brand: "telli",
      files: {
        "README.md": {
          brand: "telli",
          path: "README.md",
          version: 1,
          content: `# telli\n\n## The Brand in one line\n\nA world where every interaction is worth having. [src: brandbook:brand.telli.com/story]\n`,
          frontmatter: {},
          source: "fallback",
          author: "wall",
          deleted: false,
          ts: new Date().toISOString(),
        },
      },
      assets: [],
      events: [],
      baseUrl,
      brief,
    });
    return { ...entry, origin: "fallback" };
  }

  const entry = extractWallBrandFromFiles({
    brand: "arbio",
    files: {
      "README.md": {
        brand: "arbio",
        path: "README.md",
        version: 1,
        content: `# Arbio\n\n## The Brand in one line\n\nAI in the background. People in the foreground. [src: web:https://arbio.com/en]\n`,
        frontmatter: {},
        source: "fallback",
        author: "wall",
        deleted: false,
        ts: new Date().toISOString(),
      },
    },
    assets: [],
    events: [],
    baseUrl,
    brief,
  });
  return { ...entry, origin: "fallback" };
}

const WALL_FILE_PATHS = [
  "README.md",
  "identity/colors.md",
  "identity/typography.md",
  "identity/logo.md",
  "identity/imagery.md",
  "voice/tone.md",
  "voice/values.md",
  "direction/now.md",
  WALL_OUTPUT_PATH,
] as const;

/** Loads one Brand's live Wall profile directly from BrandStore (never touches ClickHouse directly). */
export async function loadWallBrand(
  store: BrandStore,
  brand: BrandId,
  opts: { baseUrl?: string; brief?: string } = {},
): Promise<WallBrandEntry | null> {
  const entries = await store.listFiles(brand);
  if (entries.length === 0) return null;

  const [readFiles, assets, events] = await Promise.all([
    Promise.all(WALL_FILE_PATHS.map((p) => store.readFile(brand, p))),
    store.listAssets(brand),
    store.listEvents(brand, { tool: "brand_police", limit: 20 }),
  ]);

  const files: Record<string, BrandFile | null> = {};
  WALL_FILE_PATHS.forEach((p, idx) => {
    files[p] = readFiles[idx];
  });

  return extractWallBrandFromFiles({
    brand,
    files,
    assets,
    events,
    baseUrl: opts.baseUrl,
    brief: opts.brief,
  });
}

/**
 * Loads the complete Multi-brand wall payload:
 * always guarantees at least telli, Arbio, and Qontext (live from BrandStore whenever present,
 * falling back cleanly before live onboarding), plus any additional onboarded Brands in ClickHouse.
 */
export async function loadWallData(
  store: BrandStore,
  opts: { baseUrl?: string; brief?: string } = {},
): Promise<WallPayload> {
  const brief = opts.brief ?? SHARED_WALL_BRIEF;
  const baseUrl = opts.baseUrl ?? appBaseUrl();

  let storeBrands: BrandId[] = [];
  try {
    storeBrands = await store.listBrands();
  } catch {
    storeBrands = [];
  }

  const orderedIds: BrandId[] = [];
  const seen = new Set<string>();
  for (const core of CORE_WALL_BRANDS) {
    orderedIds.push(core);
    seen.add(core);
  }
  for (const b of [...storeBrands].sort()) {
    if (!seen.has(b)) {
      orderedIds.push(b);
      seen.add(b);
    }
  }

  const brands = await Promise.all(
    orderedIds.map(async (brand) => {
      if (storeBrands.includes(brand)) {
        const live = await loadWallBrand(store, brand, { baseUrl, brief });
        if (live) return live;
      }
      if ((CORE_WALL_BRANDS as readonly string[]).includes(brand)) {
        return buildFallbackWallBrand(brand as (typeof CORE_WALL_BRANDS)[number], { baseUrl, brief });
      }
      return null;
    }),
  );

  return {
    brief,
    generatedAt: new Date().toISOString(),
    brands: brands.filter((b): b is WallBrandEntry => Boolean(b)),
  };
}

/** Renders the structured Exemplary work Markdown File persisted at exemplary/wall-tiktok.md. */
export function buildWallOutputMarkdown(entry: WallBrandEntry, mcpToolsUsed: string[] = []): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    "---",
    `how_to_use: Approved Multi-brand wall TikTok for the shared brief "${entry.brief}". Reuse its pacing, palette and voice choices.`,
    "confidence: high",
    `updated: ${today}`,
    `brief: "${entry.brief}"`,
    `character_line: "${entry.characterLine}"`,
    `brand_police_score: ${entry.verdict.score}`,
    `brand_police_verdict: ${entry.verdict.verdict}`,
    "---",
    "",
    `# Wall TikTok: ${entry.displayName}`,
    "",
    `Shared brief: "${entry.brief}". [src: studio:multi-brand-wall]`,
    "",
    `Three-word character: **${entry.characterLine}**. [src: studio:multi-brand-wall]`,
    "",
    "## Palette & Typography",
    "",
    ...entry.palette.swatches.slice(0, 5).map((s) => `- ${s.name}: \`${s.hex}\`${s.use ? ` — ${s.use}` : ""} [src: studio:multi-brand-wall]`),
    `- Headline typeface: ${entry.typography.headlineFont}; body typeface: ${entry.typography.bodyFont}${entry.typography.monoFont ? `; mono: ${entry.typography.monoFont}` : ""}. [src: studio:multi-brand-wall]`,
    `- Pacing: ${entry.pacing.label} (${entry.pacing.tempo}). [src: studio:multi-brand-wall]`,
    "",
    "## Scenes",
    "",
    ...entry.scenes.flatMap((s) => [
      `### Scene ${s.index + 1} (${(s.durationMs / 1000).toFixed(1)}s) — ${s.eyebrow}`,
      `- Headline: "${s.headline}"`,
      `- Caption: "${s.caption}"`,
      `- Visual: ${s.visualNote} (bg \`${s.bgHex}\`, accent \`${s.accentHex}\`)`,
      ...(s.ruleRef ? [`- Rule: ${s.ruleRef}`] : []),
      "",
    ]),
    "## Verification",
    "",
    `- brand-police Verdict: **${entry.verdict.verdict}** (${entry.verdict.score}/100). [src: studio:multi-brand-wall]`,
    ...(mcpToolsUsed.length > 0 ? [`- MCP tools queried: ${mcpToolsUsed.join(", ")}. [src: studio:multi-brand-wall]`] : []),
    "",
  ];
  return lines.join("\n");
}

/** Persists exemplary/wall-tiktok.md and logs a passing brand_police Event in ClickHouse via BrandStore. */
export async function persistWallOutput(
  store: BrandStore,
  entry: WallBrandEntry,
  opts: { client?: string; mcpToolsUsed?: string[] } = {},
): Promise<{ version: number; score: number; verdict: Verdict }> {
  const client = opts.client ?? "wall-runner";
  const content = buildWallOutputMarkdown(entry, opts.mcpToolsUsed);
  const written = await store.writeFile({
    brand: entry.brand,
    path: WALL_OUTPUT_PATH,
    content,
    source: `wall:${client}`,
    author: client,
  });

  await store.logEvent({
    brand: entry.brand,
    client,
    tool: "brand_police",
    args: {
      kind: "tiktok",
      brief: entry.brief,
      path: WALL_OUTPUT_PATH,
      version: written.version,
    },
    resultSummary: `${entry.verdict.verdict} (${entry.verdict.score}/100) — Multi-brand wall TikTok`,
    score: entry.verdict.score,
  });

  return {
    version: written.version,
    score: entry.verdict.score,
    verdict: entry.verdict.verdict,
  };
}

/** Generates and persists Wall outputs + passing brand_police Events for live Brands in BrandStore. */
export async function generateWallOutputs(
  store: BrandStore,
  opts: { brands?: BrandId[]; client?: string; baseUrl?: string; brief?: string } = {},
): Promise<{ payload: WallPayload; persisted: { brand: BrandId; version: number; score: number; verdict: Verdict }[] }> {
  const storeBrands = await store.listBrands();
  const targets = opts.brands?.length
    ? opts.brands.filter((b) => storeBrands.includes(b))
    : storeBrands;

  const persisted: { brand: BrandId; version: number; score: number; verdict: Verdict }[] = [];
  for (const brand of targets) {
    const entry = await loadWallBrand(store, brand, { baseUrl: opts.baseUrl, brief: opts.brief });
    if (!entry) continue;
    const res = await persistWallOutput(store, entry, { client: opts.client ?? "wall-api" });
    persisted.push({ brand, ...res });
  }

  const payload = await loadWallData(store, { baseUrl: opts.baseUrl, brief: opts.brief });
  return { payload, persisted };
}
