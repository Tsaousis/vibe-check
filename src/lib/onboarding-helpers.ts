import type { AssetMeta, BrandId, FilePath } from "@/domain";
import type { ApprovalState, ApproveResult, ConflictQuestion, OnboardEvent } from "@/brand-service/types";

/**
 * Pure helpers and state reducers for the Apple-style onboarding flow (Screens 1a–1d).
 * Kept framework-agnostic so both the client UI and server streaming routes can share them.
 */

export type OnboardingStage = "identity" | "voice" | "references" | "skills";

export const ONBOARDING_STAGES: readonly { id: OnboardingStage; label: string }[] = [
  { id: "identity", label: "Identity" },
  { id: "voice", label: "Voice" },
  { id: "references", label: "References" },
  { id: "skills", label: "Skills" },
] as const;

export interface DiscoveredSwatch {
  hex: string;
  name: string;
  role?: string;
}

export interface DiscoveredFont {
  name: string;
  role?: string;
}

export interface DiscoveredAsset {
  url: string;
  path: string;
  alt?: string;
  contentType?: string;
}

export interface DiscoveryPayload {
  brandName?: string;
  tagline?: string;
  swatches?: DiscoveredSwatch[];
  fonts?: DiscoveredFont[];
  logoUrl?: string;
  logoPath?: string;
  images?: { url: string; alt?: string; path?: string }[];
  toneSummary?: string;
}

/**
 * Wire event streamed over SSE by `POST /api/onboard`.
 * Strictly compatible with `OnboardEvent`: adds optional `content` on `file` events
 * and an optional `discovery` event for instant canvas rendering.
 */
export type StreamOnboardEvent =
  | Exclude<OnboardEvent, { type: "file" }>
  | { type: "file"; path: string; version: number; content?: string }
  | { type: "discovery"; discovery: DiscoveryPayload };

export interface LogEntry {
  id: string;
  kind: "log" | "file" | "asset" | "conflict" | "error" | "done";
  message: string;
  source?: string;
  path?: string;
  ts: string;
}

export interface ConflictItem {
  question: ConflictQuestion;
  status: "open" | "submitting" | "resolved";
  selectedOptionId?: string;
  answerLabel?: string;
  /** Why the last answer could not be saved (the card stays open). */
  error?: string;
}

export interface OnboardingSummaryCounts {
  dna: number;
  strategy: number;
  identity: number;
  expression: number;
  activation: number;
  /** Legacy counts retained for older Brand homes. */
  voice: number;
  references: number;
  skills: number;
  totalFiles: number;
  skillNames: string[];
}

export interface OnboardingRunState {
  brand: BrandId;
  brandName: string;
  tagline: string;
  toneSummary: string;
  status: "idle" | "running" | "done" | "error";
  errorMessage?: string;
  logs: LogEntry[];
  files: FilePath[];
  swatches: DiscoveredSwatch[];
  fonts: DiscoveredFont[];
  logos: DiscoveredAsset[];
  photos: DiscoveredAsset[];
  conflicts: ConflictItem[];
  activeStage: OnboardingStage;
  completedStages: OnboardingStage[];
  summary: OnboardingSummaryCounts;
}

export interface SourceSelectionConfig {
  mode: "website" | "brandbook";
  brandName?: string;
  websiteUrl: string;
  brandbookUrl?: string;
  brandbookFileName?: string;
  researchChannels: {
    website: boolean;
    instagram: boolean;
    tiktok: boolean;
    linkedin: boolean;
    youtube: boolean;
    press: boolean;
  };
  connectors: {
    figma: boolean;
    figmaUrl: string;
    canva: boolean;
    /** Canva design URLs/ids or a search query; empty imports the most recent designs. */
    canvaTarget: string;
    slack: boolean;
    slackChannel: string;
    brandbook: boolean;
    notion: boolean;
    notionUrls: string;
  };
}

// ---------- URL & Slug helpers ----------

/** Normalises user-entered website input ("qontext.ai" -> "https://qontext.ai"). */
export function normalizeWebsiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Please enter a website URL.");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("That doesn't look like a valid website URL.");
  }
  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    throw new Error("Please enter a full domain (for example, qontext.ai).");
  }
  // Remove trailing slash on root URLs for clean display.
  if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    return `${parsed.protocol}//${parsed.host}`;
  }
  return parsed.toString();
}

const BRAND_ID_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** Same rule as `assertBrandId` in the brand-store. */
export function isValidBrandSlug(slug: string): boolean {
  return BRAND_ID_RE.test(slug);
}

/** Turns user input ("  Acme Co. ") into a BrandId ("acme-co"), or "" when nothing usable is left. */
export function sanitizeBrandSlug(raw: unknown): BrandId {
  if (typeof raw !== "string") return "";
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 63)
    .replace(/-+$/, "");
  return isValidBrandSlug(slug) ? slug : "";
}

const IGNORED_SUBDOMAINS = new Set(["www", "brand", "brands", "design", "guidelines", "docs", "app", "hq", "my", "get", "try", "go"]);

/** Derives a valid BrandId slug (`^[a-z0-9][a-z0-9-]{0,62}$`) from a URL or file name. */
export function brandSlugFromUrl(input: string): BrandId {
  const trimmed = input.trim();
  if (!trimmed) return "brand";

  let candidate = "";
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const labels = url.hostname.toLowerCase().split(".").filter(Boolean);
    if (labels.length >= 3 && IGNORED_SUBDOMAINS.has(labels[0])) {
      candidate = labels[1];
    } else if (labels.length >= 2) {
      // Handle multi-part ccTLDs like example.co.uk
      const secondLast = labels[labels.length - 2];
      const isCompoundTld = labels.length >= 3 && ["co", "com", "org", "net", "gov", "ac"].includes(secondLast) && labels[labels.length - 1].length === 2;
      candidate = isCompoundTld ? labels[labels.length - 3] : labels[0];
    } else {
      candidate = labels[0] ?? "";
    }
  } catch {
    candidate = trimmed.replace(/\.pdf$/i, "");
  }

  const slug = candidate
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 62);

  return slug && /^[a-z0-9]/.test(slug) ? slug : "brand";
}

export function brandSlugFromFilename(filename: string): BrandId {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/\b(brand[-_\s]?book|brand[-_\s]?guidelines|guidelines|identity|kit)\b/gi, "")
    .trim();
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 62);
  return slug && /^[a-z0-9]/.test(slug) ? slug : "brand";
}

export function brandDisplayName(slug: string): string {
  if (!slug) return "Your brand";
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

// ---------- CSS & Markdown extraction ----------

function normalizeHex(raw: string): string | null {
  const clean = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const expanded = clean
      .split("")
      .map((c) => c + c)
      .join("");
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorSaturation(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

function colorLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function friendlyNameForHex(hex: string, varHint?: string): string {
  if (varHint) {
    const cleaned = varHint
      .replace(/^--+/, "")
      .replace(/^(color|bg|text|brand|surface|accent|theme)[-_]/i, "")
      .replace(/[-_]+/g, " ")
      .trim();
    if (cleaned.length >= 2 && cleaned.length <= 24 && !/^\d+$/.test(cleaned)) {
      return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
  const lum = colorLuminance(hex);
  const sat = colorSaturation(hex);
  if (sat < 0.1) {
    if (lum < 0.14) return "Obsidian";
    if (lum < 0.3) return "Charcoal";
    if (lum < 0.58) return "Slate";
    if (lum < 0.85) return "Silver";
    if (lum < 0.97) return "Alabaster";
    return "Pure White";
  }
  const [r, g, b] = hexToRgb(hex);
  if (r >= g && r >= b) {
    if (g > 150 && b < 110) return "Amber";
    if (b > 140) return "Rose";
    return lum > 0.65 ? "Coral" : "Crimson";
  }
  if (g >= r && g >= b) {
    if (r > 180) return "Lime";
    if (b > 140) return "Teal";
    return lum > 0.65 ? "Sage" : "Emerald";
  }
  if (r > 130) return "Violet";
  return lum > 0.6 ? "Sky" : "Cobalt";
}

/** Extracts ranked colour swatches from raw CSS (custom properties + general rules). */
export function extractHexColorsFromCss(css: string, max = 8): DiscoveredSwatch[] {
  const counts = new Map<string, { count: number; varHint?: string; isCustomProp: boolean }>();

  // 1. Capture CSS custom properties first so we preserve semantic names.
  for (const m of css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b/g)) {
    const hex = normalizeHex(m[2]);
    if (!hex) continue;
    const prev = counts.get(hex);
    counts.set(hex, {
      count: (prev?.count ?? 0) + 3,
      varHint: prev?.varHint ?? m[1],
      isCustomProp: true,
    });
  }

  // 2. Capture all hex occurrences in CSS rules.
  for (const m of css.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
    const hex = normalizeHex(m[0]);
    if (!hex) continue;
    const prev = counts.get(hex);
    counts.set(hex, {
      count: (prev?.count ?? 0) + 1,
      varHint: prev?.varHint,
      isCustomProp: prev?.isCustomProp ?? false,
    });
  }

  // Rank: prefer saturated accents and meaningful dark/light base colours over repetitive greys.
  const ranked = [...counts.entries()]
    .map(([hex, meta]) => {
      const sat = colorSaturation(hex);
      const lum = colorLuminance(hex);
      const isExtreme = lum < 0.15 || lum > 0.92;
      const score = meta.count + (meta.isCustomProp ? 4 : 0) + (sat > 0.25 ? 6 : 0) + (isExtreme ? 2 : 0);
      return { hex, meta, score, sat, lum };
    })
    .sort((a, b) => b.score - a.score);

  const usedNames = new Set<string>();
  const out: DiscoveredSwatch[] = [];
  for (const item of ranked) {
    if (out.length >= max) break;
    let name = friendlyNameForHex(item.hex, item.meta.varHint);
    if (usedNames.has(name)) name = `${name} ${out.length + 1}`;
    usedNames.add(name);
    const role =
      item.sat > 0.28
        ? "Brand accent"
        : item.lum < 0.22
          ? "Primary ink & dark surfaces"
          : item.lum > 0.9
            ? "Canvas & light surfaces"
            : "Secondary neutral";
    out.push({ hex: item.hex, name, role });
  }
  return out;
}

const GENERIC_FONTS = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "-apple-system",
  "blinkmacsystemfont",
  "segoe ui",
  "roboto",
  "helvetica",
  "helvetica neue",
  "arial",
  "apple color emoji",
  "segoe ui emoji",
  "segoe ui symbol",
  "noto color emoji",
  "inherit",
  "initial",
  "unset",
  "var",
]);

function cleanFontName(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\+/g, " ")
    .replace(/:.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 48) return null;
  if (cleaned.startsWith("var(") || cleaned.startsWith("--") || /[{}();]/.test(cleaned)) return null;
  if (GENERIC_FONTS.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

/** Extracts detected web fonts from CSS text and optional HTML (Google Fonts links, @font-face, font-family). */
export function extractFontsFromCss(css: string, html = "", max = 4): DiscoveredFont[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const name = cleanFontName(raw);
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push(name);
  };

  // 1. Google Fonts links in HTML or @import in CSS.
  const combined = `${html}\n${css}`;
  for (const m of combined.matchAll(/fonts\.googleapis\.com\/css2?\?[^"')\s>]+/gi)) {
    for (const fam of m[0].matchAll(/family=([^&:"')]+)/gi)) {
      let family = fam[1];
      try {
        family = decodeURIComponent(family);
      } catch {
        // Malformed %-escape in a scraped URL: keep the raw family name.
      }
      push(family);
    }
  }

  // 2. @font-face declarations.
  for (const m of css.matchAll(/@font-face\s*\{[^}]*font-family\s*:\s*([^;}\n]+)/gi)) {
    push(m[1]);
  }

  // 3. General font-family rules.
  for (const m of css.matchAll(/font-family\s*:\s*([^;}\n]+)/gi)) {
    const parts = m[1].split(",");
    for (const p of parts) {
      push(p);
    }
  }

  return found.slice(0, max).map((name, idx) => {
    const isMono = /mono|code|courier|jetbrains|fira/i.test(name);
    const role = isMono ? "Mono & labels" : idx === 0 ? "Display & headlines" : "Body & interface";
    return { name, role };
  });
}

/** Parses swatches out of a Markdown `identity/colors.md` File. */
export function extractColorsFromMarkdown(markdown: string): DiscoveredSwatch[] {
  const swatches: DiscoveredSwatch[] = [];
  const seen = new Set<string>();

  for (const line of markdown.split("\n")) {
    // Markdown table row: | Name | #HEX | Use |
    const tableMatch = line.match(/^\|\s*([^|]+?)\s*\|\s*(#[0-9a-fA-F]{3,6})\s*\|\s*([^|]*)\|?/);
    if (tableMatch) {
      const hex = normalizeHex(tableMatch[2]);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        const role = tableMatch[3].replace(/\[src:[^\]]+\]/g, "").trim();
        swatches.push({ hex, name: tableMatch[1].trim(), role: role || undefined });
        continue;
      }
    }

    // Bullet / inline hex: - Accent is #0071E3 ...
    for (const m of line.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
      const hex = normalizeHex(m[0]);
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      const labelMatch = line.match(/^\s*[-*]\s*\*\*([^*]+)\*\*/) ?? line.match(/^\s*[-*]\s*([A-Za-z][A-Za-z0-9 ]{1,24})\s*(?:is|:|—|-)/);
      swatches.push({
        hex,
        name: labelMatch?.[1]?.trim() || friendlyNameForHex(hex),
      });
    }
  }

  return swatches.slice(0, 8);
}

/** Parses typefaces out of a Markdown `identity/typography.md` File. */
export function extractFontsFromMarkdown(markdown: string): DiscoveredFont[] {
  const fonts: DiscoveredFont[] = [];
  const seen = new Set<string>();

  const addFont = (name: string, role?: string) => {
    const cleanName = name.trim();
    if (!cleanName || /^(rules|typography|note|never|always)$/i.test(cleanName)) return;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    fonts.push({ name: cleanName, role });
  };

  for (const line of markdown.split("\n")) {
    const boldMatch = line.match(/\*\*([^*]{2,40})\*\*/);
    if (boldMatch) {
      const beforeBold = line.slice(0, boldMatch.index ?? 0).replace(/^\s*[-*]\s*/, "").replace(/:\s*$/, "").trim();
      const afterBold = line
        .slice((boldMatch.index ?? 0) + boldMatch[0].length)
        .replace(/^[:\s—–-]+/, "")
        .replace(/\[src:[^\]]+\]/g, "")
        .trim();
      const role = beforeBold && beforeBold.length <= 32 ? beforeBold : afterBold.split(".")[0]?.slice(0, 48) || undefined;
      addFont(boldMatch[1], role);
      continue;
    }

    const withoutSources = line.replace(/\[src:[^\]]+\]/g, "").trim();
    const plainMatch =
      /^\s*[-*]\s+/.test(line) && /\b(?:font|typeface|typography)\b/i.test(withoutSources)
        ? withoutSources.match(
            /\b(?:uses?|is)\s+([A-Z][A-Za-z0-9]*(?:[ _-][A-Z][A-Za-z0-9]*){0,3})(?=\s*(?:for\b|as\b|,|\.|$))/,
          )
        : null;
    if (plainMatch) {
      const role = withoutSources
        .slice(0, plainMatch.index)
        .replace(/^\s*[-*]\s*/, "")
        .trim()
        .slice(0, 48);
      addFont(plainMatch[1], role || undefined);
    }
  }

  return fonts.slice(0, 4);
}

export function extractOneLinerFromMarkdown(markdown: string): string | null {
  const body = markdown.replace(/^---[\s\S]*?---\s*/, "").trim();
  const oneLineSection = body.match(/##\s*The Brand in one line\s*\n+([^\n#]+)/i);
  if (oneLineSection) {
    return oneLineSection[1].replace(/\[src:[^\]]+\]/g, "").trim();
  }
  const paragraphs = body
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith("#") && !p.startsWith("-") && !p.startsWith("|"));
  return paragraphs[0]?.replace(/\[src:[^\]]+\]/g, "").trim() ?? null;
}

// ---------- Stage & Summary helpers ----------

/** First Rule bullet of `voice/tone.md`, without frontmatter or Source tags. */
export function toneSummaryFromMarkdown(markdown: string): string {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return (
    body
      .split("\n")
      .find((l) => /^\s*-\s+/.test(l))
      ?.replace(/^\s*-\s+/, "")
      .replace(/\[src:[^\]]+\]/g, "")
      .trim() ?? ""
  );
}

export function stageForFilePath(filePath: string): OnboardingStage | null {
  const p = filePath.toLowerCase();
  if (p.startsWith("identity/") || p === "readme.md") return "identity";
  if (p.startsWith("voice/") || p.startsWith("direction/")) return "voice";
  if (p.startsWith("references/") || p.startsWith("exemplary/")) return "references";
  if (p.startsWith("skills/")) return "skills";
  return null;
}

export function assetPublicUrl(brand: BrandId, assetPath: string): string {
  const clean = assetPath.replace(/^\/+/, "").replace(/^assets\//, "");
  return `/api/brands/${encodeURIComponent(brand)}/assets/${clean
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/")}`;
}

export function summarizeFiles(files: FilePath[]): OnboardingSummaryCounts {
  const unique = [...new Set(files)];
  let dna = 0;
  let strategy = 0;
  let identity = 0;
  let expression = 0;
  let activation = 0;
  let voice = 0;
  let references = 0;
  let skills = 0;
  const skillNames: string[] = [];

  for (const p of unique) {
    const lower = p.toLowerCase();
    if (lower.startsWith("dna/")) dna++;
    else if (lower.startsWith("strategy/")) strategy++;
    else if (lower.startsWith("identity/")) identity++;
    else if (lower.startsWith("expression/")) expression++;
    else if (lower.startsWith("activation/")) activation++;
    else if (lower.startsWith("voice/") || lower.startsWith("direction/")) voice++;
    else if (lower.startsWith("references/") || lower.startsWith("exemplary/")) references++;
    else if (lower.startsWith("skills/")) {
      skills++;
      const m = lower.match(/^skills\/[^/]+-([a-z0-9]+)\/skill\.md$/);
      if (m) {
        const channel = m[1];
        const pretty =
          channel === "tiktok"
            ? "TikTok"
            : channel === "linkedin"
              ? "LinkedIn"
              : channel === "instagram"
                ? "Instagram"
                : channel.charAt(0).toUpperCase() + channel.slice(1);
        if (!skillNames.includes(pretty)) skillNames.push(pretty);
      }
    }
  }

  return {
    dna,
    strategy,
    identity,
    expression,
    activation,
    voice,
    references,
    skills,
    totalFiles: unique.length,
    skillNames,
  };
}

// ---------- State Reducer ----------

export function createInitialRunState(brand: BrandId): OnboardingRunState {
  return {
    brand,
    brandName: brandDisplayName(brand),
    tagline: "",
    toneSummary: "",
    status: "running",
    logs: [],
    files: [],
    swatches: [],
    fonts: [],
    logos: [],
    photos: [],
    conflicts: [],
    activeStage: "identity",
    completedStages: [],
    summary: summarizeFiles([]),
  };
}

function mergeSwatches(existing: DiscoveredSwatch[], incoming: DiscoveredSwatch[]): DiscoveredSwatch[] {
  const map = new Map(existing.map((s) => [s.hex.toUpperCase(), s]));
  for (const s of incoming) {
    const key = s.hex.toUpperCase();
    if (!map.has(key)) map.set(key, { ...s, hex: key });
  }
  return [...map.values()].slice(0, 8);
}

function mergeFonts(existing: DiscoveredFont[], incoming: DiscoveredFont[]): DiscoveredFont[] {
  const map = new Map(existing.map((f) => [f.name.toLowerCase(), f]));
  for (const f of incoming) {
    const key = f.name.toLowerCase();
    if (!map.has(key)) map.set(key, f);
  }
  return [...map.values()].slice(0, 4);
}

function advanceStage(
  current: OnboardingStage,
  completed: OnboardingStage[],
  next: OnboardingStage | null,
): { activeStage: OnboardingStage; completedStages: OnboardingStage[] } {
  if (!next) return { activeStage: current, completedStages: completed };
  const order: OnboardingStage[] = ["identity", "voice", "references", "skills"];
  const currentIdx = order.indexOf(current);
  const nextIdx = order.indexOf(next);
  const doneSet = new Set(completed);
  if (nextIdx > currentIdx) {
    for (let i = 0; i < nextIdx; i++) doneSet.add(order[i]);
    return { activeStage: next, completedStages: order.filter((s) => doneSet.has(s)) };
  }
  return { activeStage: current, completedStages: order.filter((s) => doneSet.has(s)) };
}

function isLogoAsset(asset: AssetMeta): boolean {
  return /logo|wordmark|logomark|mark|icon|favicon/i.test(asset.path);
}

function isImageAsset(asset: AssetMeta): boolean {
  if (asset.contentType) return asset.contentType.startsWith("image/");
  return /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(asset.path);
}

export function reduceOnboardEvent(state: OnboardingRunState, event: StreamOnboardEvent): OnboardingRunState {
  const ts = new Date().toISOString();
  const nextLogId = `log-${state.logs.length + 1}`;

  switch (event.type) {
    case "log": {
      const discoveredFont = event.message.match(/^Found font:\s*(.+)$/i)?.[1]?.trim();
      const swatchHex = event.message.match(/^Found swatch:\s*(#[0-9a-f]{3,6})\s*$/i)?.[1];
      const discoveredHex = swatchHex ? normalizeHex(swatchHex) : null;
      // Stages advance only when Files are written, never on log wording.
      return {
        ...state,
        fonts: discoveredFont ? mergeFonts(state.fonts, [{ name: discoveredFont }]) : state.fonts,
        swatches: discoveredHex
          ? mergeSwatches(state.swatches, [{ hex: discoveredHex, name: friendlyNameForHex(discoveredHex) }])
          : state.swatches,
        logs: [...state.logs, { id: nextLogId, kind: "log", message: event.message, source: event.source, ts }],
      };
    }

    case "discovery": {
      const d = event.discovery;
      const logos = [...state.logos];
      if (d.logoUrl && !logos.some((l) => l.url === d.logoUrl)) {
        logos.unshift({ url: d.logoUrl, path: d.logoPath ?? "assets/logo/logo.svg", alt: `${d.brandName ?? state.brandName} logo` });
      }
      const photos = [...state.photos];
      for (const img of d.images ?? []) {
        if (!photos.some((p) => p.url === img.url)) {
          photos.push({ url: img.url, path: img.path ?? img.url, alt: img.alt });
        }
      }
      return {
        ...state,
        brandName: d.brandName || state.brandName,
        tagline: d.tagline || state.tagline,
        toneSummary: d.toneSummary || state.toneSummary,
        swatches: d.swatches ? mergeSwatches(state.swatches, d.swatches) : state.swatches,
        fonts: d.fonts ? mergeFonts(state.fonts, d.fonts) : state.fonts,
        logos: logos.slice(0, 4),
        photos: photos.slice(0, 6),
      };
    }

    case "asset": {
      const asset = event.asset;
      const url = assetPublicUrl(state.brand, asset.path);
      const entry: DiscoveredAsset = {
        url,
        path: asset.path,
        contentType: asset.contentType,
        alt: asset.path.split("/").pop(),
      };
      const logos = [...state.logos];
      const photos = [...state.photos];
      if (isLogoAsset(asset) && isImageAsset(asset)) {
        if (!logos.some((l) => l.path === asset.path || l.url === url)) logos.push(entry);
      } else if (isImageAsset(asset)) {
        if (!photos.some((p) => p.path === asset.path || p.url === url)) photos.push(entry);
      }
      return {
        ...state,
        logos: logos.slice(0, 4),
        photos: photos.slice(0, 6),
        logs: [
          ...state.logs,
          { id: nextLogId, kind: "asset", message: `Saved Asset ${asset.path}`, source: "asset", path: asset.path, ts },
        ],
      };
    }

    case "file": {
      const files = state.files.includes(event.path) ? state.files : [...state.files, event.path];
      const stages = advanceStage(state.activeStage, state.completedStages, stageForFilePath(event.path));
      let swatches = state.swatches;
      let fonts = state.fonts;
      let tagline = state.tagline;
      let toneSummary = state.toneSummary;

      if (event.content) {
        if (event.path === "identity/colors.md") {
          swatches = mergeSwatches(swatches, extractColorsFromMarkdown(event.content));
        } else if (event.path === "identity/typography.md") {
          fonts = mergeFonts(fonts, extractFontsFromMarkdown(event.content));
        } else if (event.path === "README.md" && !tagline) {
          tagline = extractOneLinerFromMarkdown(event.content) ?? tagline;
        } else if (event.path === "voice/tone.md" && !toneSummary) {
          toneSummary = toneSummaryFromMarkdown(event.content) || toneSummary;
        }
      }

      return {
        ...state,
        ...stages,
        files,
        swatches,
        fonts,
        tagline,
        toneSummary,
        summary: summarizeFiles(files),
        logs: [
          ...state.logs,
          {
            id: nextLogId,
            kind: "file",
            message: `Wrote ${event.path} (v${event.version})`,
            source: stageForFilePath(event.path) ?? "file",
            path: event.path,
            ts,
          },
        ],
      };
    }

    case "conflict": {
      // Spec: at most 3 conflict questions per onboarding run.
      if (state.conflicts.length >= 3 || state.conflicts.some((c) => c.question.id === event.question.id)) {
        return state;
      }
      return {
        ...state,
        conflicts: [...state.conflicts, { question: event.question, status: "open" }],
        logs: [
          ...state.logs,
          {
            id: nextLogId,
            kind: "conflict",
            message: `Conflict detected: ${event.question.question}`,
            source: "conflict",
            ts,
          },
        ],
      };
    }

    case "error": {
      return {
        ...state,
        logs: [
          ...state.logs,
          { id: nextLogId, kind: "error", message: event.message, source: event.source ?? "warning", ts },
        ],
      };
    }

    case "done": {
      const files = [...new Set([...state.files, ...event.files])];
      return {
        ...state,
        brand: event.brand || state.brand,
        status: "done",
        files,
        activeStage: "skills",
        completedStages: ["identity", "voice", "references", "skills"],
        summary: summarizeFiles(files),
        logs: [
          ...state.logs,
          {
            id: nextLogId,
            kind: "done",
            message: `Brand home ready — ${files.length} Files built for ${state.brandName}.`,
            source: "done",
            ts,
          },
        ],
      };
    }
  }
}

/** Ends a run as failed (HTTP error, network error, or a stream that closed without `done`). */
export function failOnboardingRun(state: OnboardingRunState, message: string): OnboardingRunState {
  if (state.status === "done") return state;
  return {
    ...state,
    status: "error",
    errorMessage: message,
    logs: [
      ...state.logs,
      { id: `log-${state.logs.length + 1}`, kind: "error", message, source: "warning", ts: new Date().toISOString() },
    ],
  };
}

/** Puts a Conflict card back to open with the reason its answer was not saved. */
export function failConflictInState(state: OnboardingRunState, questionId: string, error: string): OnboardingRunState {
  return {
    ...state,
    conflicts: state.conflicts.map((item) => (item.question.id === questionId ? { ...item, status: "open", error } : item)),
  };
}

export function resolveConflictInState(
  state: OnboardingRunState,
  questionId: string,
  resolution: { optionId?: string; answerLabel: string },
): OnboardingRunState {
  return {
    ...state,
    conflicts: state.conflicts.map((item) =>
      item.question.id === questionId
        ? {
            ...item,
            status: "resolved",
            error: undefined,
            selectedOptionId: resolution.optionId,
            answerLabel: resolution.answerLabel,
          }
        : item,
    ),
  };
}

/** Plain-English summary for Screen 1b ("What we'll read"). */
export function buildReadSummary(config: SourceSelectionConfig): string {
  const parts: string[] = [];

  if (config.mode === "brandbook") {
    if (config.brandbookFileName) parts.push(`your PDF brand book (${config.brandbookFileName})`);
    if (config.brandbookUrl?.trim()) parts.push(`brand book at ${config.brandbookUrl.trim().replace(/^https?:\/\//, "")}`);
    return parts.length
      ? `We'll import documented Rules and Assets from ${parts.join(" and ")}.`
      : "Add a brand-book PDF or URL to import your Brand home.";
  }

  const host = config.websiteUrl.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const researchLabels: string[] = [];
  if (config.researchChannels.website) researchLabels.push(host || "your website");
  if (config.researchChannels.instagram) researchLabels.push("Instagram");
  if (config.researchChannels.tiktok) researchLabels.push("TikTok");
  if (config.researchChannels.linkedin) researchLabels.push("LinkedIn");
  if (config.researchChannels.youtube) researchLabels.push("YouTube");
  if (config.researchChannels.press) researchLabels.push("public press");

  if (researchLabels.length === 1) {
    parts.push(`public pages on ${researchLabels[0]}`);
  } else if (researchLabels.length > 1) {
    const last = researchLabels[researchLabels.length - 1];
    const head = researchLabels.slice(0, -1).join(", ");
    parts.push(`${head} and ${last}`);
  }

  if (config.connectors.figma) {
    parts.push(config.connectors.figmaUrl.trim() ? "your Figma design library" : "Figma tokens");
  }
  if (config.connectors.notion) {
    parts.push(config.connectors.notionUrls.trim() ? "your Notion pages" : "Notion (add a page URL)");
  }
  if (config.connectors.canva) {
    parts.push(config.connectors.canvaTarget.trim() ? `Canva designs matching "${config.connectors.canvaTarget.trim()}"` : "your recent Canva designs");
  }
  if (config.connectors.slack) {
    const ch = config.connectors.slackChannel.trim();
    parts.push(ch ? `Slack notes from ${ch.startsWith("#") ? ch : `#${ch}`}` : "your Slack channels");
  }
  if (config.connectors.brandbook) {
    if (config.brandbookFileName) parts.push(`brand-book PDF (${config.brandbookFileName})`);
    else if (config.brandbookUrl?.trim()) parts.push(`brand book (${config.brandbookUrl.trim().replace(/^https?:\/\//, "")})`);
    else parts.push("your brand book");
  }

  if (parts.length === 0) {
    return "Turn on at least one source above so we know where to look.";
  }
  return `We'll read ${parts.join(", ")}.`;
}

// ---------- Calibration approval ----------

/** Questions still blocking approval: unsettled Conflicts streamed in this run or open in the Brand home. */
export function approvalBlockers(state: OnboardingRunState, server?: Pick<ApprovalState, "openConflicts"> | null): string[] {
  const local = state.conflicts.filter((c) => c.status !== "resolved").map((c) => c.question.question);
  const remote = (server?.openConflicts ?? []).map((c) => c.question);
  return [...new Set([...local, ...remote])];
}

export type ApprovalOutcome =
  | { kind: "approved"; message: string; version: number; skills: string[] }
  | { kind: "skills-failed"; message: string; version: number }
  | { kind: "error"; message: string };

/** Turns the approval API response into what Calibration shows; Skill failures are never reported as success. */
export function describeApprovalResponse(status: number, body: unknown): ApprovalOutcome {
  const data = (body ?? {}) as Partial<ApproveResult> & { error?: string };
  if (status < 200 || status >= 300 || !data.approval || !data.skills) {
    return { kind: "error", message: data.error || `Approval failed (${status})` };
  }
  const version = data.approval.version;
  if (data.skills.status === "failed") {
    return { kind: "skills-failed", version, message: `Brand approved, but Skill generation failed: ${data.skills.error}` };
  }
  const skills = data.skills.paths;
  return {
    kind: "approved",
    version,
    skills,
    message: skills.length ? `Brand approved. ${skills.length} Skill${skills.length === 1 ? "" : "s"} regenerated.` : "Brand approved. Skills already up to date.",
  };
}
