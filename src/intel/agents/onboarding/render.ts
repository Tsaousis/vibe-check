import type { LlmPart } from "@/intel/llm";
import type { RawSource, SourceTag } from "@/intel/types";
import { formatSourceTag, serializeFile } from "@/intel/markdown";
import { normalizeHex, type FetchedAsset, type FontUse, type Swatch } from "@/intel/connectors";
import type { FileDraft, RuleDraft } from "./schema";

export const BRAND_FILES: Record<string, { title: string; how_to_use: string }> = {
  "README.md": { title: "", how_to_use: "Start here. Five-minute overview of the Brand for new joiners and agents." },
  "identity/logo.md": { title: "Logo", how_to_use: "Use only the logo Assets listed here, unaltered." },
  "identity/colors.md": { title: "Colours", how_to_use: "Use only these colours in any visual." },
  "identity/typography.md": { title: "Typography", how_to_use: "Use only these font families and follow the casing Rules." },
  "identity/imagery.md": { title: "Imagery", how_to_use: "Follow these Rules when choosing or generating images." },
  "identity/motion.md": { title: "Motion", how_to_use: "Follow these Rules for any animation or video timing." },
  "voice/tone.md": { title: "Tone", how_to_use: "Write every caption, post and script in this tone." },
  "voice/values.md": { title: "Values", how_to_use: "Never contradict these values in any content." },
  "voice/vocabulary.md": { title: "Vocabulary", how_to_use: "Use these words and spellings; avoid the banned ones." },
  "direction/now.md": { title: "Now", how_to_use: "Use this to make content timely: what the company is pushing right now." },
};

export interface Grounding {
  /** Source tags the model may cite, as `kind:detail`. */
  tags: Map<string, SourceTag>;
  palette: Swatch[];
  fonts: FontUse[];
}

export interface Digest {
  text: string;
  images: LlmPart[];
}

const tagKey = (t: SourceTag) => `${t.kind}:${t.detail}`;

export function buildGrounding(sources: RawSource[], palette: Swatch[], fonts: FontUse[], tagOf: (s: RawSource) => SourceTag): Grounding {
  return { tags: new Map(sources.map((s) => [tagKey(tagOf(s)), tagOf(s)])), palette, fonts };
}

const INLINE_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function buildDigest(sources: RawSource[], assets: FetchedAsset[], g: Grounding, tagOf: (s: RawSource) => SourceTag, maxImages = 4): Digest {
  const assetLines = assets.map((a) => `- ${a.asset.path} (${a.role}, ${a.asset.mime}, from ${a.asset.originalUrl})`);
  const text = [
    `Source tags (cite exactly): ${[...g.tags.keys()].join(", ")}`,
    `Extracted palette (exact hex, use count, * = design token): ${g.palette.slice(0, 16).map((s) => `${s.hex}${s.token ? "*" : ""} x${s.count}`).join(", ") || "none"}`,
    `Extracted font families: ${g.fonts.slice(0, 8).map((f) => `${f.family} x${f.count}`).join(", ") || "none"}`,
    `Assets saved:\n${assetLines.join("\n") || "none"}`,
    ...sources.map((s) => `\n### Source ${formatSourceTag(tagOf(s))} (${s.url})\n${s.text}`),
  ].join("\n");
  const images: LlmPart[] = assets
    .filter((a) => INLINE_IMAGE_MIMES.has(a.asset.mime) && a.bytes.byteLength < 1_500_000)
    .slice(0, maxImages)
    .flatMap((a) => [
      { text: `Image ${a.asset.path} (${a.role}):` },
      { inlineData: { mimeType: a.asset.mime, data: Buffer.from(a.bytes).toString("base64") } },
    ]);
  return { text, images };
}

const HEX_RE = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;

/** Keep only Rules that cite real Sources and, for colours and fonts, name values the site actually uses. */
export function groundRules(path: string, rules: RuleDraft[], g: Grounding): { text: string; sources: SourceTag[] }[] {
  const palette = new Set(g.palette.map((s) => s.hex));
  const fonts = new Map(g.fonts.map((f) => [f.family.toLowerCase(), f.family]));
  const out: { text: string; sources: SourceTag[] }[] = [];
  for (const r of rules ?? []) {
    let text = (r.text ?? "").replace(/\[src:[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
    const sources = [...new Set(r.sources ?? [])].map((s) => g.tags.get(s.trim())).filter((t): t is SourceTag => !!t);
    if (!text || !sources.length) continue;
    if (path === "identity/colors.md") {
      const value = r.value ? normalizeHex(r.value) : null;
      const hexes = [...text.matchAll(HEX_RE)].map((m) => normalizeHex(m[0]));
      if ((r.value && !value) || [value, ...hexes].some((h) => h && !palette.has(h))) continue;
      if (value && !hexes.includes(value)) text = `${text} \`${value}\``;
    }
    if (path === "identity/typography.md" && r.value && !fonts.has(r.value.trim().toLowerCase())) continue;
    out.push({ text, sources });
  }
  return out;
}

/** Deterministic Rules straight from the CSS, used when the model gives none that survive grounding. */
export function fallbackRules(path: string, g: Grounding, cssTag: SourceTag): { text: string; sources: SourceTag[] }[] {
  if (path === "identity/colors.md")
    return g.palette.slice(0, 6).map((s) => ({
      text: `\`${s.hex}\` is used ${s.count} times across the site${s.token ? " (design token)" : ""}`,
      sources: [cssTag],
    }));
  if (path === "identity/typography.md")
    return g.fonts.slice(0, 3).map((f, i) => ({
      text: `${i === 0 ? "Primary" : "Secondary"} font family ${f.family}`,
      sources: [cssTag],
    }));
  return [];
}

export interface RenderInput {
  path: string;
  title: string;
  draft: Partial<FileDraft> | undefined;
  rules: { text: string; sources: SourceTag[] }[];
  updated: string;
  /** Extra Markdown (e.g. an Assets section) appended after the Rules. */
  extra?: string;
}

const clamp01 = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : d);

export function renderFile({ path, title, draft, rules, updated, extra }: RenderInput): string {
  const fm = {
    how_to_use: draft?.how_to_use?.trim() || BRAND_FILES[path]?.how_to_use || "Read before making anything public.",
    confidence: rules.length ? clamp01(draft?.confidence, 0.5) : Math.min(clamp01(draft?.confidence, 0.2), 0.2),
    updated,
  };
  const body = [
    `# ${title}`,
    draft?.summary?.trim() || (rules.length ? "" : "No clear evidence in the Sources yet."),
    rules.length ? `## Rules\n\n${rules.map((r) => `- ${r.text} ${r.sources.map(formatSourceTag).join(" ")}`).join("\n")}` : "",
    extra ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return serializeFile(fm, `${body}\n`);
}
