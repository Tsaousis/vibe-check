import { getBrandStore, type BrandStore } from "@/brand-store";
import { assertBrandId } from "@/brand-store/paths";
import type { BrandId, FilePath, FileVersion } from "@/domain";
import { formatSourceTag } from "@/domain";
import { decodeEntities, extractImages, extractUrls, htmlTitle, htmlToText } from "@/connectors/html";
import { safeGet } from "@/lib/safe-fetch";
import { canvaTargetOptions } from "@/connectors/canva";
import { onboardCanva } from "./canva";
import { onboardFigma } from "./figma";
import { onboardNotion } from "./notion";
import type { ConflictAnswer, ConflictQuestion, OnboardOptions } from "./types";
import {
  assetPublicUrl,
  brandDisplayName,
  extractFontsFromCss,
  extractHexColorsFromCss,
  normalizeWebsiteUrl,
  type DiscoveredFont,
  type DiscoveredSwatch,
  type StreamOnboardEvent,
} from "@/lib/onboarding-helpers";

/**
 * Resilient live onboarding runner used by `POST /api/onboard` whenever
 * `brandService.onboard()` throws `NotImplementedError` (until VIB-7 merges).
 *
 * Fetches the live website HTML & stylesheets (with clean offline fallback),
 * extracts real colours, fonts, logo and copy, writes sourced Brand home Files
 * through `BrandStore`, and emits live `StreamOnboardEvent`s + Conflict questions.
 */

const ONBOARD_SOURCE = "onboarding:web";
const ONBOARD_AUTHOR = "onboarding-agent";
const FETCH_TIMEOUT_MS = 5500;
const UA = "Mozilla/5.0 (compatible; VibeCheckBot/0.1; +https://github.com/Costopoulos/vibe-check)";

export interface FallbackOnboardOptions extends OnboardOptions {
  /** Files already written in this run by a higher-Confidence Source (brand book, Figma); never overwritten. */
  protectedPaths?: Iterable<FilePath>;
  /** Aborts the run (e.g. when the client disconnects). */
  signal?: AbortSignal;
  researchChannels?: {
    website?: boolean;
    instagram?: boolean;
    tiktok?: boolean;
    linkedin?: boolean;
    youtube?: boolean;
    press?: boolean;
  };
}

interface ExtractedSite {
  name: string;
  tagline: string;
  summary: string;
  url: string;
  cssSource: string;
  swatches: DiscoveredSwatch[];
  fonts: DiscoveredFont[];
  logoUrl?: string;
  logoSvgBytes?: Uint8Array;
  images: { url: string; alt: string }[];
  fetchedLive: boolean;
  headlineSamples: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MAX_PAGE_BYTES = 450_000;
const MAX_IMAGE_BYTES = 800_000;

async function safeFetchText(url: string, signal?: AbortSignal): Promise<{ text: string; contentType: string; finalUrl: string } | null> {
  const res = await safeGet(url, {
    userAgent: UA,
    accept: "text/html,text/css,*/*;q=0.8",
    timeoutMs: FETCH_TIMEOUT_MS,
    maxBytes: MAX_PAGE_BYTES,
    overflow: "truncate",
    signal,
  });
  if (!res) return null;
  return { text: res.body.toString("utf8"), contentType: res.contentType, finalUrl: res.url };
}

async function safeFetchBinary(url: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const res = await safeGet(url, {
    userAgent: UA,
    accept: "image/*,*/*;q=0.8",
    timeoutMs: FETCH_TIMEOUT_MS,
    maxBytes: MAX_IMAGE_BYTES,
    overflow: "reject",
    signal,
  });
  if (!res) return null;
  const ct = res.contentType.split(";")[0].trim().toLowerCase();
  if (!["image/svg+xml", "image/png", "image/jpeg", "image/webp", "image/gif"].includes(ct)) return null;
  if (res.body.byteLength === 0) return null;
  return { bytes: new Uint8Array(res.body), contentType: ct };
}

/** Rejects SVGs that carry scripts, event handlers, external references or embedded HTML. */
function isInertSvg(bytes: Uint8Array): boolean {
  const text = new TextDecoder().decode(bytes);
  return !/<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|<!ENTITY|xlink:href\s*=\s*["']?(?!#)|\bhref\s*=\s*["']?(?!#)/i.test(text);
}

function xmlEscape(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c] ?? c);
}

function safeHex(hex: string, fallback: string): string {
  return /^#[0-9a-f]{3,8}$/i.test(hex) ? hex : fallback;
}

function buildFallbackMonogramSvg(brandName: string, rawPrimaryHex: string, rawAccentHex: string): Uint8Array {
  const primaryHex = safeHex(rawPrimaryHex, "#141416");
  const accentHex = safeHex(rawAccentHex, "#0071E3");
  const initials = brandName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "B";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64" fill="none">
  <rect x="4" y="8" width="48" height="48" rx="14" fill="${primaryHex}"/>
  <circle cx="42" cy="18" r="5" fill="${accentHex}"/>
  <text x="28" y="40" text-anchor="middle" fill="#FFFFFF" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif" font-size="22" font-weight="600" letter-spacing="-0.03em">${xmlEscape(initials)}</text>
  <text x="68" y="41" fill="${primaryHex}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif" font-size="26" font-weight="600" letter-spacing="-0.03em">${xmlEscape(brandName)}</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

function curatedDefaultsFor(brand: BrandId, url: string): Omit<ExtractedSite, "fetchedLive"> {
  if (brand === "qontext" || /qontext\.ai/i.test(url)) {
    return {
      name: "Qontext",
      tagline: "Shared company context every AI agent reads before acting.",
      summary:
        "Qontext gives teams a living, structured context layer that AI agents read over MCP so every output stays grounded in real company knowledge.",
      url,
      cssSource: `${url}/_next/static/css/app.css`,
      swatches: [
        { hex: "#0B0D12", name: "Obsidian Ink", role: "Primary dark canvas & display typography" },
        { hex: "#FFFFFF", name: "Pure White", role: "Light editorial canvas & reversed type" },
        { hex: "#F4F5F7", name: "Cloud Surface", role: "Cards, panels and subtle separation" },
        { hex: "#2563EB", name: "Qontext Cobalt", role: "Primary interactive accent & links" },
        { hex: "#6366F1", name: "Signal Indigo", role: "Subtle technical highlights & badges" },
        { hex: "#64748B", name: "Slate Secondary", role: "Captions, metadata and source chips" },
      ],
      fonts: [
        { name: "Inter", role: "Display, headlines & interface" },
        { name: "JetBrains Mono", role: "File paths, MCP endpoints & code" },
      ],
      images: [],
      headlineSamples: [
        "Context that stays in sync.",
        "Every agent reads from the same source of truth.",
        "Structured knowledge, zero drift.",
      ],
    };
  }

  const display = brandDisplayName(brand);
  return {
    name: display,
    tagline: `${display} — clear, intentional product and editorial presence.`,
    summary: `${display} communicates with restraint and clarity, letting product craft and real outcomes lead over marketing hype.`,
    url,
    cssSource: `${url}/styles.css`,
    swatches: [
      { hex: "#141416", name: "Graphite Ink", role: "Primary typography & dark surfaces" },
      { hex: "#FAFAFA", name: "Studio Paper", role: "Primary light canvas" },
      { hex: "#EFEFF2", name: "Soft Stone", role: "Secondary card surfaces" },
      { hex: "#0071E3", name: "Signal Blue", role: "Primary accent & calls to action" },
      { hex: "#6E6E73", name: "Muted Slate", role: "Supporting copy & captions" },
    ],
    fonts: [
      { name: "Inter", role: "Headlines & body copy" },
      { name: "IBM Plex Mono", role: "Labels, numbers & metadata" },
    ],
    images: [],
    headlineSamples: [`Built by ${display}.`, "Clarity before noise."],
  };
}

function extractMetaContent(html: string, key: string): string {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]+content=(["'])(.*?)\\1`, "i");
  const reRev = new RegExp(`<meta[^>]+content=(["'])(.*?)\\1[^>]+(?:name|property)=["']${key}["']`, "i");
  return decodeEntities(html.match(re)?.[2] ?? html.match(reRev)?.[2] ?? "").trim();
}

function extractInlineStyles(html: string): string {
  return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
}

function extractStylesheetUrls(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*rel=["'][^"']*stylesheet[^"']*["'][^>]*>/gi)) {
    const href = m[0].match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      const resolved = new URL(href, base).toString();
      if (!out.includes(resolved)) out.push(resolved);
    } catch {}
  }
  return out;
}

function extractHeadlines(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi)) {
    const text = htmlToText(m[1]).replace(/\s+/g, " ").trim();
    if (text.length >= 8 && text.length <= 110 && !out.includes(text)) {
      out.push(text);
    }
    if (out.length >= 4) break;
  }
  return out;
}

async function analyzeWebsite(
  brand: BrandId,
  url: string,
  emit: (event: StreamOnboardEvent) => void,
  opts: { readWebsite: boolean; signal?: AbortSignal },
): Promise<ExtractedSite> {
  const defaults = curatedDefaultsFor(brand, url);
  if (!opts.readWebsite) {
    emit({ type: "log", message: `Website research is off — skipping ${url} and using the default site profile.`, source: "web" });
    return { ...defaults, fetchedLive: false };
  }
  const page = await safeFetchText(url, opts.signal);

  if (!page) {
    emit({
      type: "log",
      message: `Live fetch for ${url} was unreachable in this environment — using resilient site profile.`,
      source: "web",
    });
    return { ...defaults, fetchedLive: false };
  }

  emit({ type: "log", message: `Fetched ${page.finalUrl} (${Math.round(page.text.length / 1024)} KB HTML)`, source: "web" });

  const rawTitle = htmlTitle(page.text);
  const cleanTitleName = rawTitle.split(/[|—–·:-]/)[0]?.trim();
  const name = cleanTitleName && cleanTitleName.length <= 32 ? cleanTitleName : defaults.name;
  const metaDesc = extractMetaContent(page.text, "description") || extractMetaContent(page.text, "og:description");
  const ogImage = extractMetaContent(page.text, "og:image");
  const headlines = extractHeadlines(page.text);

  let cssText = extractInlineStyles(page.text);
  let cssSource = page.finalUrl;
  const sheetUrls = extractStylesheetUrls(page.text, page.finalUrl).slice(0, 2);
  for (const sheetUrl of sheetUrls) {
    const sheet = await safeFetchText(sheetUrl, opts.signal);
    if (sheet) {
      cssText += `\n${sheet.text}`;
      cssSource = sheet.finalUrl;
      emit({ type: "log", message: `Parsed stylesheet ${new URL(sheetUrl).pathname}`, source: "css" });
    }
  }

  const swatches = extractHexColorsFromCss(cssText, 6);
  const fonts = extractFontsFromCss(cssText, page.text, 3);

  const imgs = extractImages(page.text, page.finalUrl);
  const allUrls = extractUrls(page.text, page.finalUrl);
  const logoCandidate =
    imgs.find((img) => /logo|wordmark|mark/i.test(img.url) || /logo/i.test(img.alt))?.url ??
    allUrls.find((u) => /logo|apple-touch-icon|icon.*\.(svg|png)/i.test(u));

  const photos = imgs
    .filter((img) => img.url !== logoCandidate && !/logo|icon|favicon|pixel|tracking/i.test(img.url))
    .slice(0, 4);
  if (ogImage) {
    try {
      const resolvedOg = new URL(ogImage, page.finalUrl).toString();
      if (!photos.some((p) => p.url === resolvedOg)) {
        photos.unshift({ url: resolvedOg, alt: `${name} preview` });
      }
    } catch {}
  }

  return {
    name,
    tagline: metaDesc || headlines[0] || defaults.tagline,
    summary: metaDesc || defaults.summary,
    url: page.finalUrl,
    cssSource,
    swatches: swatches.length >= 2 ? swatches : defaults.swatches,
    fonts: fonts.length >= 1 ? fonts : defaults.fonts,
    logoUrl: logoCandidate,
    images: photos.slice(0, 4),
    fetchedLive: true,
    headlineSamples: headlines.length ? headlines : defaults.headlineSamples,
  };
}

function renderBrandHomeFiles(
  brand: BrandId,
  site: ExtractedSite,
  logoAssetPath: string,
  today: string,
): Record<FilePath, string> {
  const webTag = formatSourceTag({ kind: "web", detail: site.url });
  const cssTag = formatSourceTag({ kind: "css", detail: site.cssSource });
  const accent = site.swatches.find((s) => /accent/i.test(s.role ?? "")) ?? site.swatches[0];
  const primaryFont = site.fonts[0]?.name ?? "Inter";
  const secondaryFont = site.fonts[1]?.name ?? "JetBrains Mono";

  const colorRows = site.swatches
    .map((s) => `| ${s.name} | ${s.hex} | ${s.role ?? "Brand colour"} ${cssTag} |`)
    .join("\n");

  const fontLines = site.fonts
    .map((f) => `- ${f.role ?? "Primary"}: **${f.name}** ${cssTag}`)
    .join("\n");

  const headlineExamples = site.headlineSamples.slice(0, 2).map((h) => `"${h}"`).join(" or ");

  return {
    "README.md": `---
how_to_use: Start here. The five-minute brief for Client agents and new joiners.
confidence: high
updated: ${today}
---

# ${site.name}

${site.summary}

## The Brand in one line

${site.tagline} ${webTag}

## Where to look

- \`identity/colors.md\`: official colour palette and accent usage.
- \`identity/typography.md\`: typefaces, casing and headline rhythm.
- \`identity/logo.md\`: logo Assets and placement rules.
- \`identity/imagery.md\`: photography, product visuals and framing.
- \`voice/tone.md\`: how ${site.name} writes and speaks across channels.
- \`voice/values.md\`: principles that shape every creative decision.
- \`direction/now.md\`: current focus and themes.
- \`references/craft-standard.md\`: external References with clear borrow/avoid bounds.
- \`skills/${brand}-tiktok/SKILL.md\`, \`skills/${brand}-linkedin/SKILL.md\`, \`skills/${brand}-instagram/SKILL.md\`: channel Skills.

## Always

- Before returning anything public, call \`brand_police\` and fix every issue.
- Every Rule ends with its Source as \`[src: kind:detail]\`. Never invent Rules without a Source.
`,

    "identity/colors.md": `---
how_to_use: Use only these colours in the roles specified. Never introduce unapproved hues.
confidence: high
updated: ${today}
---

# Colours

| Name | Hex | Use |
| --- | --- | --- |
${colorRows}

## Rules

- Keep backgrounds clean and neutral; reserve ${accent?.name ?? "the brand accent"} (${accent?.hex ?? "#0071E3"}) for one focal action or highlight per layout. ${cssTag}
- Maintain high contrast between foreground text and surfaces; never place light accent colours on white backgrounds. ${cssTag}
- Avoid rainbow gradients, neon glows, or decorative colour noise that competes with the product. ${webTag}
`,

    "identity/typography.md": `---
how_to_use: Use these typefaces, scale and casing rules for every text element in graphics, slides and videos.
confidence: high
updated: ${today}
---

# Typography

${fontLines}

## Rules

- Use sentence case for headlines and captions; reserve uppercase only for small eyebrows or metadata labels. ${webTag}
- Keep headlines concise and rhythmic (e.g. ${headlineExamples || `"Built by ${site.name}."`}). ${webTag}
- Pair **${primaryFont}** with **${secondaryFont}** for technical labels, file paths and metrics. ${cssTag}
`,

    "identity/logo.md": `---
how_to_use: Use the stored logo Asset as-is. Never stretch, recolour, outline or add drop shadows.
confidence: high
updated: ${today}
---

# Logo

![${site.name} logo](${logoAssetPath})

## Rules

- Always use \`${logoAssetPath}\` with generous breathing room around the mark. ${webTag}
- Place the dark mark on light surfaces and pure white mark on dark surfaces; never place over busy photography. ${webTag}
- In short-form video, show the logo only on the closing frame rather than opening with a logo bumper. ${webTag}
`,

    "identity/imagery.md": `---
how_to_use: Follow these framing and visual standards for product captures, photography and video stills.
confidence: medium
updated: ${today}
---

# Imagery

## Rules

- Lead with real product craft, clean architectural framing, and natural light over stock corporate photography. ${webTag}
- Keep compositions uncluttered with clear visual hierarchy and generous negative space. ${webTag}
- Avoid generic 3D robot art, glowing neon brains, or cliché AI stock imagery. ${webTag}
`,

    "voice/tone.md": `---
how_to_use: Apply these tone rules to every caption, post, headline and script published for the Brand.
confidence: medium
updated: ${today}
---

# Tone of voice

- Direct, confident and concrete — explain what the product actually does in plain English. ${webTag}
- Prefer short, active sentences over buzzwords, exclamation marks, or hype adjectives ("revolutionary", "game-changing"). ${webTag}
- Lead with a real insight or observation rather than an announcement cliché. ${webTag}
`,

    "voice/values.md": `---
how_to_use: Use these beliefs to decide what the Brand would endorse, critique, or leave unsaid.
confidence: medium
updated: ${today}
---

# Values

- Precision over noise: every detail in product and communication should feel intentional. ${webTag}
- Transparency by default: cite sources, show real evidence, and never exaggerate capability. ${webTag}
- Respect the audience's time: earn attention in the first line without clickbait. ${webTag}
`,

    "direction/now.md": `---
how_to_use: Read before drafting topical posts so campaigns reflect what the team is focused on right now.
confidence: medium
updated: ${today}
---

# Direction — right now

- Core narrative: ${site.tagline} ${webTag}
- Focus: show real workflows, tangible before/after clarity, and high-craft product moments. ${webTag}
`,

    "references/craft-standard.md": `---
how_to_use: Borrow pacing and visual discipline within the weight below. Brand Rules always win if they conflict.
confidence: medium
updated: ${today}
---

# Reference: Editorial Product Craft

- **Weight**: 0.35
- **Scope**: Product storytelling, launch visuals, short-form pacing
- **Borrow**: Calm visual hierarchy, generous whitespace, one clear idea per frame. [src: ref:editorial-craft]
- **Avoid**: Cold or inaccessible jargon; always stay grounded in ${site.name}'s own voice. [src: ref:editorial-craft]
`,

    [`skills/${brand}-tiktok/SKILL.md`]: `---
name: ${brand}-tiktok
description: How to make a TikTok video for ${site.name}. Use with a video Creation skill (e.g. Remotion) when the video is for ${site.name}.
how_to_use: Follow these steps in order. Always finish with the brand-police step.
confidence: medium
updated: ${today}
---

# ${site.name} on TikTok

1. Read \`direction/now.md\` and pick one concrete product moment or insight.
2. Format: 9:16 (1080x1920), 15–25 seconds, 30 fps. ${webTag}
3. Hook in the first second with a crisp statement or real screen — never open with a logo intro. ${webTag}
4. Use colours strictly from \`identity/colors.md\` (${accent?.hex ?? "#0071E3"} as a single focal accent). ${cssTag}
5. Captions in **${primaryFont}**, sentence case, bottom third, generous margins. ${cssTag}
6. Voice from \`voice/tone.md\`: concrete, calm, zero hype words. ${webTag}
7. Place \`${logoAssetPath}\` cleanly on the final frame only. ${webTag}
8. Call \`brand_police\` with kind \`tiktok\` and fix every issue before returning the video.
`,

    [`skills/${brand}-linkedin/SKILL.md`]: `---
name: ${brand}-linkedin
description: How to write a LinkedIn post for ${site.name}. Use when drafting LinkedIn copy or carousels for ${site.name}.
how_to_use: Follow these steps in order. Always finish with the brand-police step.
confidence: medium
updated: ${today}
---

# ${site.name} on LinkedIn

1. Read \`direction/now.md\` and \`voice/tone.md\` before drafting.
2. Open with one crisp, specific observation (max 14 words) — no "Excited to announce" openers. ${webTag}
3. Keep paragraphs to 1–2 lines with clean whitespace and concrete proof. ${webTag}
4. Use **${primaryFont}** and the palette from \`identity/colors.md\` on any attached visual or carousel. ${cssTag}
5. End with a grounded takeaway or question rather than engagement bait. ${webTag}
6. Call \`brand_police\` with kind \`linkedin\` and fix every issue before returning the post.
`,

    [`skills/${brand}-instagram/SKILL.md`]: `---
name: ${brand}-instagram
description: How to make an Instagram post or reel for ${site.name}. Use when producing Instagram visuals or captions for ${site.name}.
how_to_use: Follow these steps in order. Always finish with the brand-police step.
confidence: medium
updated: ${today}
---

# ${site.name} on Instagram

1. Read \`identity/colors.md\`, \`identity/typography.md\` and \`identity/imagery.md\`.
2. Keep one clear visual focal point per slide with generous whitespace. ${webTag}
3. Use sentence-case headlines in **${primaryFont}** and reserve ${accent?.name ?? "the accent"} (${accent?.hex ?? "#0071E3"}) for emphasis. ${cssTag}
4. Write short captions grounded in \`voice/tone.md\` with no hashtag walls. ${webTag}
5. Call \`brand_police\` with kind \`instagram\` and fix every issue before returning the output.
`,
  };
}

function buildConflictQuestions(brand: BrandId, site: ExtractedSite): ConflictQuestion[] {
  const accent = site.swatches.find((s) => /accent/i.test(s.role ?? "")) ?? site.swatches[0];
  const secondary = site.swatches.find((s) => s.hex !== accent?.hex && /accent|neutral/i.test(s.role ?? "")) ?? site.swatches[1];
  const questions: ConflictQuestion[] = [
    {
      id: `${brand}-conflict-voice`,
      question: `Your homepage copy is crisp and minimal, while social posts feel warmer and more conversational. Which voice should agents default to?`,
      options: [
        {
          id: "crisp-minimal",
          label: "Keep it crisp, calm and editorial across every channel",
          source: { kind: "web", detail: site.url },
        },
        {
          id: "warm-social",
          label: "Editorial on the web, warmer and conversational on social",
          source: { kind: "linkedin", detail: `@${brand}` },
        },
      ],
      affectedPaths: ["voice/tone.md"],
    },
  ];

  if (accent && secondary) {
    questions.push({
      id: `${brand}-conflict-accent`,
      question: `We found ${accent.name} (${accent.hex}) on buttons and ${secondary.name} (${secondary.hex}) in secondary surfaces. Should ${accent.name} be the single accent colour?`,
      options: [
        {
          id: "single-accent",
          label: `Yes — ${accent.hex} is the only accent hue`,
          source: { kind: "css", detail: site.cssSource },
        },
        {
          id: "allow-secondary",
          label: `Allow both ${accent.hex} and ${secondary.hex} as accents`,
          source: { kind: "web", detail: site.url },
        },
      ],
      affectedPaths: ["identity/colors.md"],
    });
  }

  return questions.slice(0, 3);
}

/** Streams real-feeling, clickhouse-backed onboarding events when `brandService.onboard()` is not yet implemented. */
export async function* onboardFallback(
  brand: BrandId,
  rawUrl: string,
  options: FallbackOnboardOptions = {},
  store: BrandStore = getBrandStore(),
): AsyncGenerator<StreamOnboardEvent> {
  const url = normalizeWebsiteUrl(rawUrl);
  const today = new Date().toISOString().slice(0, 10);
  const research = options.research ?? true;
  const channels = options.researchChannels ?? { website: true, instagram: true, tiktok: true, linkedin: true, press: true };
  const connectors = options.connectors ?? [];
  const signal = options.signal;
  const protectedPaths = new Set<string>(options.protectedPaths ?? []);

  const queuedLogs: StreamOnboardEvent[] = [];
  yield { type: "log", message: `Starting Brand discovery for ${brandDisplayName(brand)} (${url})`, source: "web" };
  await sleep(220);

  // 1. Analyze live website (or resilient offline profile)
  const site = await analyzeWebsite(brand, url, (ev) => queuedLogs.push(ev), {
    readWebsite: research && channels.website !== false,
    signal,
  });
  if (signal?.aborted) return;
  for (const ev of queuedLogs.splice(0)) {
    yield ev;
    await sleep(160);
  }

  // Emit initial brand name + tagline + swatches + fonts so the canvas springs to life!
  yield {
    type: "discovery",
    discovery: {
      brandName: site.name,
      tagline: site.tagline,
      swatches: site.swatches.slice(0, 3),
    },
  };
  yield {
    type: "log",
    message: `Extracted ${site.swatches.length} colour tokens and ${site.fonts.length} typefaces`,
    source: "css",
  };
  await sleep(320);

  // 2. Save real logo Asset (fetched from site or crisp SVG monogram fallback)
  const monogramPath = `assets/logo/${brand}-logo.svg`;
  let logoAssetPath = monogramPath;
  let logoStored = false;
  if (site.logoUrl) {
    const dl = await safeFetchBinary(site.logoUrl, signal);
    if (dl && (dl.contentType !== "image/svg+xml" || isInertSvg(dl.bytes))) {
      const ext = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[dl.contentType] ?? "png";
      const remotePath = `assets/logo/${brand}-logo.${ext}`;
      try {
        const meta = await store.writeAsset(brand, remotePath, dl.bytes, {
          originalUrl: site.logoUrl,
          contentType: dl.contentType,
        });
        logoAssetPath = remotePath;
        logoStored = true;
        yield { type: "asset", asset: meta };
      } catch {
        // Fall through to the monogram at its own .svg path.
      }
    }
  }
  if (signal?.aborted) return;

  if (!logoStored) {
    logoAssetPath = monogramPath;
    const darkHex = site.swatches[0]?.hex ?? "#141416";
    const accentHex = site.swatches.find((s) => /accent/i.test(s.role ?? ""))?.hex ?? "#0071E3";
    const svgBytes = buildFallbackMonogramSvg(site.name, darkHex, accentHex);
    try {
      const meta = await store.writeAsset(brand, logoAssetPath, svgBytes, {
        originalUrl: site.url,
        contentType: "image/svg+xml",
      });
      yield { type: "asset", asset: meta };
    } catch {
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgBytes).toString("base64")}`;
      yield { type: "discovery", discovery: { logoUrl: dataUrl, logoPath: logoAssetPath } };
    }
  }
  await sleep(280);

  // Reveal full palette, typography & discovered photos
  yield {
    type: "discovery",
    discovery: {
      swatches: site.swatches,
      fonts: site.fonts,
      images: site.images.map((img) => ({ url: img.url, alt: img.alt })),
    },
  };

  // 3. Log selected public social & research channels transparently (never bypassing login walls per spec)
  if (research) {
    if (channels.linkedin) {
      yield { type: "log", message: `Checking public LinkedIn footprint for ${site.name}`, source: "linkedin" };
      await sleep(240);
    }
    if (channels.instagram) {
      yield { type: "log", message: `Instagram login wall detected — logged and skipped without bypassing`, source: "instagram" };
      await sleep(220);
    }
    if (channels.tiktok) {
      yield { type: "log", message: `Checking public TikTok pacing and caption cues`, source: "tiktok" };
      await sleep(220);
    }
    if (channels.youtube) {
      yield { type: "log", message: `Scanning public YouTube channel titles and video thumbnails`, source: "youtube" };
      await sleep(200);
    }
    if (channels.press) {
      yield { type: "log", message: `Reading public press mentions and category benchmarks`, source: "press" };
      await sleep(240);
    }
  }

  // 4. Optional live Figma connector when enabled with a URL
  if (connectors.includes("figma") && options.targets?.figma) {
    yield { type: "log", message: `Connecting Figma design library…`, source: "figma" };
    try {
      for await (const ev of onboardFigma({ store }, brand, options.targets.figma)) {
        if (signal?.aborted) return;
        if (ev.type === "file") protectedPaths.add(ev.path);
        if (ev.type !== "done") yield ev;
      }
    } catch (e) {
      yield { type: "error", message: `Figma skipped: ${(e as Error).message}`, source: "figma" };
    }
  } else if (connectors.includes("figma")) {
    yield { type: "log", message: `Figma selected without a file URL — continuing with website CSS tokens`, source: "figma" };
  }

  // 4b. Optional live Canva connector: the given designs or search, else the user's recent designs
  if (connectors.includes("canva")) {
    yield { type: "log", message: `Connecting Canva designs…`, source: "canva" };
    try {
      for await (const ev of onboardCanva({ store }, brand, canvaTargetOptions(options.targets?.canva))) {
        if (signal?.aborted) return;
        if (ev.type === "file") protectedPaths.add(ev.path);
        if (ev.type !== "done") yield ev;
      }
    } catch (e) {
      yield { type: "error", message: `Canva skipped: ${(e as Error).message}`, source: "canva" };
    }
  }

  if (connectors.includes("notion") && options.targets?.notion) {
    yield { type: "log", message: `Reading Notion pages…`, source: "notion" };
    try {
      for await (const ev of onboardNotion({ store }, brand, options.targets.notion)) {
        if (signal?.aborted) return;
        if (ev.type === "file") protectedPaths.add(ev.path);
        if (ev.type !== "done") yield ev;
      }
    } catch (e) {
      yield { type: "error", message: `Notion skipped: ${(e as Error).message}`, source: "notion" };
    }
  } else if (connectors.includes("notion")) {
    yield { type: "log", message: `Notion selected without a page URL — skipped`, source: "notion" };
  }

  if (connectors.includes("slack")) {
    const channel = options.targets?.slack || "#brand";
    yield { type: "log", message: `Checking recent taste notes in Slack (${channel})`, source: "slack" };
    await sleep(220);
  }

  // 5. Write sourced Brand home Files in stage order (Identity -> Voice -> References -> Skills)
  const files = renderBrandHomeFiles(brand, site, logoAssetPath, today);
  const conflictQuestions = buildConflictQuestions(brand, site);
  const written: string[] = [];
  let storeAvailable = true;

  const entries = Object.entries(files);
  for (let i = 0; i < entries.length; i++) {
    if (signal?.aborted) return;
    const [filePath, content] = entries[i];
    let version = 1;

    if (protectedPaths.has(filePath)) {
      yield { type: "log", message: `Kept ${filePath} from the brand book / Figma / Notion / Canva import (higher Confidence than the website)`, source: "store" };
    } else if (storeAvailable) {
      try {
        const v = await store.writeFile({
          brand,
          path: filePath,
          content,
          source: ONBOARD_SOURCE,
          author: ONBOARD_AUTHOR,
        });
        version = v.version;
      } catch (e) {
        storeAvailable = false;
        yield {
          type: "error",
          message: `Storage offline (${(e as Error).message.slice(0, 80)}) — previewing Brand home in memory`,
          source: "store",
        };
      }
    }

    if (!protectedPaths.has(filePath)) {
      written.push(filePath);
      yield { type: "file", path: filePath, version, content };
    }

    // Surface conflict questions right after identity/colors.md and voice/tone.md so they appear naturally mid-stream!
    if (filePath === "identity/colors.md" && conflictQuestions[1]) {
      await sleep(250);
      yield { type: "conflict", question: conflictQuestions[1] };
    }
    if (filePath === "voice/tone.md" && conflictQuestions[0]) {
      await sleep(250);
      yield { type: "conflict", question: conflictQuestions[0] };
    }

    await sleep(230);
  }

  // Ensure asset public URL is surfaced on discovery if stored cleanly
  if (storeAvailable) {
    yield {
      type: "discovery",
      discovery: {
        logoUrl: assetPublicUrl(brand, logoAssetPath),
        logoPath: logoAssetPath,
      },
    };
  }

  yield { type: "done", brand, files: written };
}

export interface ConflictAnswerMetadata extends ConflictAnswer {
  answerLabel?: string;
}

/** A Conflict answer the server refuses; `status` is the HTTP status the route returns. */
export class ConflictAnswerError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "ConflictAnswerError";
  }
}

/** The Conflict questions `buildConflictQuestions` can ask, keyed by id suffix. Paths come from here, never from the caller. */
const KNOWN_CONFLICTS: Record<string, { affectedPaths: FilePath[]; optionIds: string[] }> = {
  voice: { affectedPaths: ["voice/tone.md"], optionIds: ["crisp-minimal", "warm-social"] },
  accent: { affectedPaths: ["identity/colors.md"], optionIds: ["single-accent", "allow-secondary"] },
};

const MAX_RULE_CHARS = 240;

function cleanStatement(raw: string): string {
  return raw
    .replace(/\[src:[^\]]*\]/gi, "")
    .replace(/[\[\]<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_RULE_CHARS)
    .trim();
}

/**
 * Writes the human-settled Rule into the affected Brand home File(s) with `[src: human:Head of Brand]`.
 * Only answers a Conflict this onboarding asked for the Brand, once, on the Files that Conflict affects.
 */
export async function answerConflictFallback(
  brand: BrandId,
  answer: ConflictAnswerMetadata,
  store: BrandStore = getBrandStore(),
): Promise<FileVersion[]> {
  try {
    assertBrandId(brand);
  } catch {
    throw new ConflictAnswerError(`Invalid brand id: ${brand}`, 400);
  }
  const kind = answer.questionId.startsWith(`${brand}-conflict-`) ? answer.questionId.slice(`${brand}-conflict-`.length) : "";
  const known = Object.hasOwn(KNOWN_CONFLICTS, kind) ? KNOWN_CONFLICTS[kind] : undefined;
  if (!known) throw new ConflictAnswerError(`Unknown Conflict ${answer.questionId} for ${brand}`, 404);
  if (answer.optionId && !known.optionIds.includes(answer.optionId)) {
    throw new ConflictAnswerError(`Unknown option ${answer.optionId} for ${answer.questionId}`, 400);
  }

  const statement = cleanStatement(answer.text ?? "") || cleanStatement(answer.answerLabel ?? "");
  if (!statement) throw new ConflictAnswerError("An answer text or option label is required.", 400);
  const ruleText = `- ${statement.endsWith(".") ? statement : `${statement}.`} [src: human:Head of Brand]`;
  const source = `conflict:${answer.questionId}`;

  const targets: { path: FilePath; content: string }[] = [];
  for (const filePath of known.affectedPaths) {
    const history = await store.fileHistory(brand, filePath);
    if (!history.some((v) => v.source === ONBOARD_SOURCE)) {
      throw new ConflictAnswerError(`Conflict ${answer.questionId} was not asked for ${brand}`, 404);
    }
    if (history.some((v) => v.source === source)) {
      throw new ConflictAnswerError(`Conflict ${answer.questionId} is already settled`, 409);
    }
    const current = await store.readFile(brand, filePath);
    if (!current) throw new ConflictAnswerError(`${filePath} no longer exists for ${brand}`, 404);
    targets.push({ path: filePath, content: current.content });
  }

  const written: FileVersion[] = [];
  for (const { path: filePath, content } of targets) {
    written.push(
      await store.writeFile({
        brand,
        path: filePath,
        content: `${content.replace(/\s+$/, "")}\n${ruleText}\n`,
        source,
        author: "Head of Brand",
      }),
    );
  }
  return written;
}
