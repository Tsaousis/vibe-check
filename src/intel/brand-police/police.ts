import type { BrandStore } from "@/intel/brand-store";
import type { Llm } from "@/intel/llm";
import type { BrandId, PoliceContent, PoliceIssue, PoliceKind, Verdict, VerdictKind } from "@/intel/types";
import { nearest, rgbToHex, type Rgb } from "./color";
import { judge, vision } from "./judge";
import { dominantColors, loadFrames, type Frame, type MediaOptions } from "./media";
import { appliesTo, cite, compileRules, loadBrandRules, type CompiledRules } from "./rules";
import { readScene } from "./scene";
import { runTextChecks, type TextUnit } from "./text-checks";

export const POLICE_TOOL = "brand_police";
/** Colours further than this (CIEDE2000) from every Brand colour are off-palette (spec). */
export const MAX_DELTA_E = 10;

export interface PoliceInput {
  kind: PoliceKind;
  /** A bare string is text content. */
  content: PoliceContent | string;
  /** The Client agent calling, for the Retrieval log. */
  client?: string;
}

export interface PoliceOptions {
  media?: MediaOptions;
  /** Share of a frame a flat colour must cover before it is held to the palette. */
  minColorShare?: number;
  /** Write the Retrieval log event (default true; false when the caller logs, e.g. the MCP server). */
  log?: boolean;
}

/** Any hard issue gives fail; otherwise the judge score decides: ≥ 80 pass, 60–79 needs human, < 60 fail. */
export function band(score: number, hasHard: boolean): VerdictKind {
  if (hasHard) return "fail";
  if (score >= 80) return "pass";
  if (score >= 60) return "needs_human";
  return "fail";
}

function paletteIssues(c: CompiledRules, colors: { rgb: Rgb; where: string }[]): PoliceIssue[] {
  if (!c.visual.palette.length) return [];
  const seen = new Set<string>();
  const out: PoliceIssue[] = [];
  for (const { rgb, where } of colors) {
    const n = nearest(rgb, c.visual.palette);
    if (!n || n.deltaE <= MAX_DELTA_E) continue;
    const hex = rgbToHex(rgb);
    if (seen.has(hex)) continue;
    seen.add(hex);
    const options = [...new Set(c.visual.palette.map((p) => p.hex))].join(", ");
    out.push(
      cite(
        n.entry.rule,
        "hard",
        `${where}: colour ${hex} is ΔE ${n.deltaE.toFixed(1)} from the nearest Brand colour; replace it with ${n.entry.hex} (Brand colours: ${options}).`,
      ),
    );
  }
  return out;
}

function fontIssues(c: CompiledRules, fonts: { family: string; where: string }[]): PoliceIssue[] {
  if (!c.visual.fonts.length) return [];
  const allowed = new Map(c.visual.fonts.map((f) => [f.family.toLowerCase(), f]));
  const families = [...new Set(c.visual.fonts.map((f) => f.family))];
  const seen = new Set<string>();
  return fonts.flatMap(({ family, where }) => {
    const key = family.toLowerCase();
    if (allowed.has(key) || seen.has(key)) return [];
    seen.add(key);
    return [cite(c.visual.fonts[0].rule, "hard", `${where}: font "${family}" isn't a Brand font; set it in ${families.join(" or ")}.`)];
  });
}

/** Keeps the first issue per (Rule, severity, fix) so one mistake is reported once. */
function dedupe(issues: PoliceIssue[]): PoliceIssue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.severity}|${i.path}|${i.rule}|${i.fix}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function normalize(content: PoliceInput["content"]): PoliceContent {
  return typeof content === "string" ? { type: "text", text: content } : content;
}

function summarizeArgs(kind: PoliceKind, c: PoliceContent) {
  switch (c.type) {
    case "text":
      return { kind, type: c.type, text: c.text.length > 280 ? `${c.text.slice(0, 280)}…` : c.text };
    case "images":
      return { kind, type: c.type, images: c.images.length };
    case "file":
      return { kind, type: c.type, path: c.path };
    case "url":
      return { kind, type: c.type, url: c.url };
    case "scene":
      return { kind, type: c.type };
  }
}

/**
 * brand-police: check a Client agent's output against the Brand and return a Verdict
 * whose every issue cites the Rule, File path and Source it comes from. Logged as an Event.
 */
export async function police(
  store: BrandStore,
  llm: Llm,
  brand: BrandId,
  input: PoliceInput,
  options: PoliceOptions = {},
): Promise<Verdict> {
  const content = normalize(input.content);
  const { kind } = input;
  const all = await loadBrandRules(store, brand);
  const rules = { ...all, rules: all.rules.filter((r) => appliesTo(r, kind)) };
  const compiled = compileRules(rules.rules, kind);
  const hard: PoliceIssue[] = [];
  let judged: { score: number; issues: PoliceIssue[] };

  if (content.type === "text") {
    const where = kind === "linkedin" ? "post" : kind === "text" ? "text" : "caption";
    hard.push(...runTextChecks(compiled.text, [{ text: content.text, where, role: "post" }]));
    judged = await judge(llm, kind, rules, { text: content.text });
  } else if (content.type === "scene") {
    const facts = readScene(content.spec);
    const sceneJson = typeof content.spec === "string" ? content.spec : JSON.stringify(content.spec, null, 2);
    hard.push(...paletteIssues(compiled, facts.colors));
    hard.push(...fontIssues(compiled, facts.fonts));
    const hook = compiled.visual.hook;
    if (hook && facts.hookStartSeconds !== undefined && facts.hookStartSeconds > hook.maxSeconds) {
      hard.push(
        cite(
          hook.rule,
          "hard",
          `The hook starts at ${facts.hookStartSeconds.toFixed(1)} s; move it into the first ${hook.maxSeconds} s (start the video on it).`,
        ),
      );
    }
    hard.push(...runTextChecks(compiled.text, facts.texts.map<TextUnit>((t) => ({ ...t, role: "caption" }))));
    const [v, j] = await Promise.all([
      compiled.visual.banned.length ? vision(llm, compiled.visual.banned, { sceneJson }) : Promise.resolve({ issues: [], texts: [] }),
      judge(llm, kind, rules, { text: `Scene spec:\n${sceneJson}` }),
    ]);
    hard.push(...v.issues);
    judged = j;
  } else {
    const { frames } = await loadFrames(content, options.media);
    hard.push(...paletteIssues(compiled, frames.flatMap((f: Frame) => dominantColors(f, options.minColorShare).map((d) => ({ rgb: d.rgb, where: f.label })))));
    const [v, j] = await Promise.all([vision(llm, compiled.visual.banned, { frames }), judge(llm, kind, rules, { frames })]);
    hard.push(...v.issues);
    hard.push(...runTextChecks(compiled.text, v.texts.map<TextUnit>((t) => ({ text: t.text, where: t.where, role: "caption" }))));
    judged = j;
  }

  const issues = dedupe([...hard, ...judged.issues]);
  const hasHard = issues.some((i) => i.severity === "hard");
  // A hard issue fails regardless of taste; cap the score so it never reads as a pass.
  const score = hasHard ? Math.min(judged.score, 59) : judged.score;
  const verdict: Verdict = { score, verdict: band(score, hasHard), issues };

  const nHard = issues.filter((i) => i.severity === "hard").length;
  if (options.log !== false) await store.logEvent({
    ts: new Date().toISOString(),
    brand,
    client: input.client ?? "unknown",
    tool: POLICE_TOOL,
    args: summarizeArgs(kind, content),
    resultSummary: `${verdict.verdict} ${score}: ${nHard} hard, ${issues.length - nHard} soft`,
    score,
  });
  return verdict;
}
