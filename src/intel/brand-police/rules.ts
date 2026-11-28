import type { BrandStore } from "@/intel/brand-store";
import { extractRules, formatSourceTag, parseFile } from "@/intel/markdown";
import type { BrandId, PoliceIssue, PoliceKind } from "@/intel/types";

/** A Rule as brand-police cites it: exact text, the File it lives in and its `[src: ...]` tag(s). */
export interface CitedRule {
  id: string; // "R1", "R2", ... stable within one police call
  rule: string;
  path: string;
  source: string;
}

export interface BrandRules {
  rules: CitedRule[];
  exemplary: { path: string; body: string }[];
}

/** Folders that hold sourced lines but are not the Brand's own Rules. */
const NOT_RULES = ["exemplary/", "references/", "skills/", "taste-log"];

export async function loadBrandRules(store: BrandStore, brand: BrandId): Promise<BrandRules> {
  const paths = await store.listFiles(brand);
  const rules: CitedRule[] = [];
  const exemplary: BrandRules["exemplary"] = [];
  for (const path of paths) {
    if (!path.endsWith(".md")) continue;
    const file = await store.readFile(brand, path);
    if (!file) continue;
    const { body } = parseFile(file.content);
    if (path.startsWith("exemplary/")) {
      exemplary.push({ path, body: body.trim() });
      continue;
    }
    if (NOT_RULES.some((p) => path.startsWith(p))) continue;
    for (const r of extractRules(body)) {
      rules.push({
        id: `R${rules.length + 1}`,
        rule: r.text,
        path,
        source: r.sources.map(formatSourceTag).join(" "),
      });
    }
  }
  return { rules, exemplary };
}

export function cite(rule: CitedRule, severity: PoliceIssue["severity"], fix: string): PoliceIssue {
  return { rule: rule.rule, path: rule.path, source: rule.source, severity, fix };
}

// ---------------------------------------------------------------------------
// Compiling Rules into deterministic hard checks. Every check is derived from a
// Rule's wording, so adding or removing a Rule changes what is checked.

const PROHIBITIVE = /\b(never|banned|ban|don't|do not|avoid|no|not|without|forbidden)\b/i;
const CHANNELS: PoliceKind[] = ["tiktok", "linkedin", "instagram"];

export type TextCheck =
  | { type: "banned"; term: string; rule: CitedRule }
  | { type: "maxExclamations"; max: number; rule: CitedRule }
  | { type: "case"; style: "sentence" | "lower"; rule: CitedRule }
  | { type: "maxLength"; max: number; unit: "characters" | "words"; rule: CitedRule }
  | { type: "maxHashtags"; max: number; rule: CitedRule }
  | { type: "noEmoji"; rule: CitedRule };

export interface VisualChecks {
  palette: { hex: string; rule: CitedRule }[];
  fonts: { family: string; rule: CitedRule }[];
  hook?: { maxSeconds: number; rule: CitedRule };
  /** Prohibitions that need eyes (faces, alcohol, ...), checked by the vision task. */
  banned: CitedRule[];
}

export interface CompiledRules {
  text: TextCheck[];
  visual: VisualChecks;
}

const QUOTED = /["“”«»]([^"“”«»]+)["“”«»]/g;
const HEX = /#([0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const NUM = "(\\d+(?:\\.\\d+)?)";

/** A Rule naming a channel only applies to that channel. */
export function appliesTo(rule: CitedRule, kind: PoliceKind): boolean {
  const named = CHANNELS.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(rule.rule));
  return named.length === 0 || named.includes(kind);
}

function textChecksFor(rule: CitedRule): TextCheck[] {
  const t = rule.rule;
  const out: TextCheck[] = [];
  const limit = (unit: string) =>
    t.match(new RegExp(`\\b(?:at most|max(?:imum)?|under|no more than|up to|fewer than|less than)\\s+${NUM}\\s+${unit}`, "i"));

  // A quoted term is banned only when its own clause prohibits it: `Never say "x"` bans x,
  // `Call it "x", not a database` doesn't. List items (`Avoid "a", "b" and "c"`) inherit.
  let banning = false;
  for (const m of t.matchAll(QUOTED)) {
    const clause = t.slice(0, m.index).replace(QUOTED, "").split(/[,;.—]/).pop() ?? "";
    if (!/^\s*(?:and|or|nor)?\s*$/i.test(clause)) banning = PROHIBITIVE.test(clause);
    if (banning) out.push({ type: "banned", term: m[1].trim(), rule });
  }
  const excl = t.match(/more than (one|\d+) exclamation/i);
  if (excl) out.push({ type: "maxExclamations", max: excl[1] === "one" ? 1 : Number(excl[1]), rule });
  else if (/\bno exclamation marks?\b/i.test(t)) out.push({ type: "maxExclamations", max: 0, rule });

  if (/\bsentence[- ]case\b/i.test(t)) out.push({ type: "case", style: "sentence", rule });
  else if (/\blower[- ]?case\b/i.test(t) && /caption|headline|title|text/i.test(t)) out.push({ type: "case", style: "lower", rule });

  for (const unit of ["characters", "words"] as const) {
    const m = limit(unit === "characters" ? "(?:characters|chars)" : "words");
    if (m) out.push({ type: "maxLength", max: Number(m[1]), unit, rule });
  }
  const tags = limit("hashtags");
  if (tags) out.push({ type: "maxHashtags", max: Number(tags[1]), rule });
  else if (/\bno hashtags\b/i.test(t)) out.push({ type: "maxHashtags", max: 0, rule });
  if (/\bno emojis?\b|\bnever use emojis?\b/i.test(t)) out.push({ type: "noEmoji", rule });
  return out;
}

const FONT_FILE = /typograph|font|type\b/i;
const FONT_NAME = /\b(?:[Ii]n|[Uu]se|[Ss]et in|[Ff]ont:?|[Tt]ypeface:?|[Ff]amily:?)\s+`?([A-Z][\w-]*(?:\s+[A-Z][\w-]*)*)`?/g;

export function compileRules(rules: CitedRule[], kind: PoliceKind): CompiledRules {
  const compiled: CompiledRules = { text: [], visual: { palette: [], fonts: [], banned: [] } };
  for (const rule of rules) {
    if (!appliesTo(rule, kind)) continue;
    const text = textChecksFor(rule);
    compiled.text.push(...text);

    const prohibitive = PROHIBITIVE.test(rule.rule);
    const hexes = [...rule.rule.matchAll(HEX)].map((m) => normalizeHex(m[0]));
    if (hexes.length && !prohibitive) compiled.visual.palette.push(...hexes.map((hex) => ({ hex, rule })));

    if (FONT_FILE.test(rule.path) || /\bfont|typeface\b/i.test(rule.rule)) {
      for (const m of rule.rule.matchAll(FONT_NAME)) compiled.visual.fonts.push({ family: m[1], rule });
    }
    const hook = rule.rule.match(new RegExp(`\\bhook\\b.*?\\b(?:first|within|under|by)\\s+(?:the\\s+first\\s+)?${NUM}\\s*(?:s\\b|sec|seconds)`, "i"));
    if (hook) compiled.visual.hook = { maxSeconds: Number(hook[1]), rule };

    if (prohibitive && !text.length && !hexes.length && !hook) compiled.visual.banned.push(rule);
  }
  return compiled;
}

export function normalizeHex(hex: string): string {
  const h = hex.replace("#", "").toUpperCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}
