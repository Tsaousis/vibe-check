import { parseFrontmatter, parseRules, stripSourceTags, type BrandFile, type BrandId, type Rule } from "@/domain";
import type { BrandStore } from "@/brand-store";

/** Channels a Brand has a Skill for (skills/<brand>-<channel>/SKILL.md). */
export const CHANNELS = ["tiktok", "linkedin", "instagram"] as const;
export type Channel = (typeof CHANNELS)[number];

/** The rule every Client agent must follow before publishing; repeated in server instructions and get_skill. */
export function brandPoliceInstruction(kind?: string): string {
  const k = kind ? ` with kind "${kind}"` : "";
  return `Before returning anything public (posts, videos, images, copy), call brand_police${k} on the final output and fix every issue it returns. Brand Rules always win over References and over your Creation skill's defaults.`;
}

export interface ColorToken {
  name: string;
  hex: string;
  use: string;
}

export interface BrandSummary {
  brand: BrandId;
  oneLiner: string;
  colors: ColorToken[];
  typography: string[];
  voice: string[];
  topRules: Rule[];
  skills: string[];
  files: string[];
}

const IMPERATIVE = /\b(never|always|only|no|don't|do not|must|at most)\b/i;
const CONFIDENCE_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

function bodyOf(file: BrandFile | null): string {
  return file ? parseFrontmatter(file.content).body : "";
}

function firstParagraph(body: string): string {
  return (
    body
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#") && !p.startsWith("-") && !p.startsWith("|")) ?? ""
  );
}

function parseColorTable(body: string): ColorToken[] {
  const out: ColorToken[] = [];
  for (const line of body.split("\n")) {
    const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
    const hexIdx = cells.findIndex((c) => /^#[0-9a-f]{3,8}$/i.test(c));
    if (hexIdx < 0) continue;
    out.push({ name: cells[0] === cells[hexIdx] ? "" : cells[0], hex: cells[hexIdx].toUpperCase(), use: cells[hexIdx + 1] ?? "" });
  }
  // Fall back to inline hex codes when the File has no table.
  if (out.length === 0) for (const m of body.matchAll(/#[0-9a-f]{6}\b/gi)) out.push({ name: "", hex: m[0].toUpperCase(), use: "" });
  return out;
}

function ruleTexts(file: BrandFile | null): string[] {
  return file ? parseRules(file.content, file.path).map((r) => r.text) : [];
}

/** Compact Brand summary: colour tokens, typography, voice and the top Rules. */
export async function getBrandSummary(store: BrandStore, brand: BrandId, opts: { maxRules?: number } = {}): Promise<BrandSummary> {
  const [entries, readme, colors, typography, tone] = await Promise.all([
    store.listFiles(brand),
    store.readFile(brand, "README.md"),
    store.readFile(brand, "identity/colors.md"),
    store.readFile(brand, "identity/typography.md"),
    store.readFile(brand, "voice/tone.md"),
  ]);
  const files = entries.map((e) => e.path);

  const ruleFiles = await Promise.all(
    files.filter((p) => /^(identity|voice)\//.test(p)).map((p) => store.readFile(brand, p)),
  );
  const ranked = ruleFiles
    .filter((f): f is BrandFile => !!f)
    .flatMap((f) => {
      const conf = CONFIDENCE_RANK[String(parseFrontmatter(f.content).frontmatter.confidence ?? "medium")] ?? 1;
      return parseRules(f.content, f.path).map((rule) => ({ rule, rank: (IMPERATIVE.test(rule.text) ? 0 : 10) + conf }));
    })
    .sort((a, b) => a.rank - b.rank);

  const readmeBody = bodyOf(readme);
  const oneLinerSection = readmeBody.match(/## The Brand in one line\s*\n+([^\n]+)/);
  return {
    brand,
    oneLiner: stripSourceTags(oneLinerSection?.[1] ?? firstParagraph(readmeBody)),
    colors: parseColorTable(bodyOf(colors)),
    typography: ruleTexts(typography),
    voice: [firstParagraph(bodyOf(tone)), ...ruleTexts(tone)].filter(Boolean),
    topRules: ranked.slice(0, opts.maxRules ?? 10).map((r) => r.rule),
    skills: files.filter((p) => /^skills\/[^/]+\/SKILL\.md$/.test(p)).map((p) => p.split("/")[1]),
    files,
  };
}

export function formatBrandSummary(s: BrandSummary): string {
  const lines = [`# ${s.brand}`, "", s.oneLiner, ""];
  if (s.colors.length) {
    lines.push("## Colour tokens");
    for (const c of s.colors) lines.push(`- ${c.name ? `${c.name} ` : ""}${c.hex}${c.use ? `: ${c.use}` : ""}`);
    lines.push("");
  }
  if (s.typography.length) lines.push("## Typography", ...s.typography.map((t) => `- ${t}`), "");
  if (s.voice.length) lines.push("## Voice", ...s.voice.map((t) => `- ${t}`), "");
  if (s.topRules.length) {
    lines.push("## Top Rules");
    for (const r of s.topRules) lines.push(`- ${r.text} (${r.path}; ${r.sources.map((x) => `${x.kind}:${x.detail}`).join(", ")})`);
    lines.push("");
  }
  lines.push(
    "## Next",
    `- Skills: ${s.skills.length ? s.skills.join(", ") : "none yet"}. Call get_skill(channel) for the one you need.`,
    "- Call get_direction for what the Brand is pushing now, get_references(goal) for what it borrows from.",
    "- Use grep/search/cat for anything else; ls lists every File.",
    `- ${brandPoliceInstruction()}`,
  );
  return lines.join("\n");
}

/** This Brand's Skill for a channel, or null. Prefers skills/<brand>-<channel>/, then any skills/*-<channel>/. */
export async function getSkillFile(store: BrandStore, brand: BrandId, channel: string): Promise<BrandFile | null> {
  const own = await store.readFile(brand, `skills/${brand}-${channel}/SKILL.md`);
  if (own) return own;
  const other = (await store.listFiles(brand, { prefix: "skills" })).find((e) =>
    new RegExp(`^skills/[^/]*-${channel}/SKILL\\.md$`).test(e.path),
  );
  return other ? store.readFile(brand, other.path) : null;
}

export interface ReferenceHit {
  path: string;
  name: string;
  weight: number;
  scope: string;
  score: number;
  body: string;
}

function terms(s: string): string[] {
  return s.toLowerCase().split(/\W+/).filter((t) => t.length > 2);
}

/**
 * References ranked for a goal: weight x (1 + keyword overlap with scope/body).
 * Simple version; proportional weighting comes with the References ticket.
 */
export async function getReferences(store: BrandStore, brand: BrandId, goal: string, k = 3): Promise<ReferenceHit[]> {
  const entries = (await store.listFiles(brand, { prefix: "references" })).filter((e) => e.path.endsWith(".md"));
  const goalTerms = terms(goal);
  const hits: ReferenceHit[] = [];
  for (const e of entries) {
    const file = await store.readFile(brand, e.path);
    if (!file) continue;
    const { frontmatter, body } = parseFrontmatter(file.content);
    const weight = Math.min(1, Math.max(0, Number(frontmatter.weight ?? 0.5) || 0));
    const scope = String(frontmatter.scope ?? "");
    const hay = `${scope} ${scope} ${body}`.toLowerCase();
    const overlap = goalTerms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
    const name = body.match(/^#\s+(?:Reference:\s*)?(.+)$/m)?.[1]?.trim() ?? e.path;
    hits.push({ path: e.path, name, weight, scope, score: weight * (1 + overlap), body: body.trim() });
  }
  return hits.sort((a, b) => b.score - a.score || b.weight - a.weight).slice(0, Math.max(1, k));
}
