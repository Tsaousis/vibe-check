import type { Llm, LlmPart } from "@/intel/llm";
import type { PoliceIssue, PoliceKind } from "@/intel/types";
import type { Frame } from "./media";
import { cite, type BrandRules, type CitedRule } from "./rules";

export const JUDGE_TASK = "brand-police.judge";
export const VISION_TASK = "brand-police.vision";

const ruleList = (rules: CitedRule[]) => rules.map((r) => `${r.id} (${r.path}): ${r.rule}`).join("\n");
const frameParts = (frames: Frame[]): LlmPart[] =>
  frames.flatMap((f) => [{ text: `[${f.label}]` }, { inlineData: { mimeType: "image/jpeg", data: f.jpeg.toString("base64") } }]);

export interface JudgeAnswer {
  score: number;
  issues: { rule_id: string; problem: string; fix: string }[];
}

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "integer", description: "0-100: how much this feels like the Brand" },
    issues: {
      type: "array",
      items: {
        type: "object",
        properties: { rule_id: { type: "string" }, problem: { type: "string" }, fix: { type: "string" } },
        required: ["rule_id", "problem", "fix"],
      },
    },
  },
  required: ["score", "issues"],
};

/** Gemini judge: tone and "does this feel like us", scored against Rules and Exemplary work. */
export async function judge(
  llm: Llm,
  kind: PoliceKind,
  brand: BrandRules,
  content: { text?: string; frames?: Frame[] },
): Promise<{ score: number; issues: PoliceIssue[] }> {
  const parts: LlmPart[] = [
    { text: `Channel: ${kind}\n\nBrand Rules:\n${ruleList(brand.rules)}` },
    { text: `Exemplary work (approved, on-brand):\n${brand.exemplary.map((e) => `--- ${e.path}\n${e.body}`).join("\n") || "(none)"}` },
    { text: "Content to judge:" },
    ...(content.text ? [{ text: content.text }] : []),
    ...frameParts(content.frames ?? []),
  ];
  const a = await llm.json<JudgeAnswer>({
    task: JUDGE_TASK,
    tier: "pro",
    system:
      "You are brand-police, the head of brand's strict reviewer. Score 0-100 how much the content feels like this Brand " +
      "(tone, voice, imagery, taste) judged only against the Brand Rules and Exemplary work. 80+ means publish as is, " +
      "60-79 means a human should look, below 60 means off-brand. For each problem, cite the rule_id it breaks and give one concrete fix " +
      "(exact replacement words, colour or edit). Don't invent rules.",
    parts,
    schema: JUDGE_SCHEMA,
  });
  const byId = new Map(brand.rules.map((r) => [r.id, r]));
  const score = Math.max(0, Math.min(100, Math.round(Number(a.score) || 0)));
  const issues = (a.issues ?? []).flatMap((i) => {
    const r = byId.get(String(i.rule_id).trim());
    return r && i.fix ? [cite(r, "soft", i.fix)] : [];
  });
  return { score, issues };
}

export interface VisionAnswer {
  violations: { rule_id: string; where: string; evidence: string; fix: string }[];
  texts: { where: string; text: string }[];
}

const VISION_SCHEMA = {
  type: "object",
  properties: {
    violations: {
      type: "array",
      items: {
        type: "object",
        properties: { rule_id: { type: "string" }, where: { type: "string" }, evidence: { type: "string" }, fix: { type: "string" } },
        required: ["rule_id", "where", "evidence", "fix"],
      },
    },
    texts: {
      type: "array",
      items: { type: "object", properties: { where: { type: "string" }, text: { type: "string" } }, required: ["where", "text"] },
    },
  },
  required: ["violations", "texts"],
};

/**
 * Vision pass: which banned elements (faces, alcohol, ...) are visibly present, and the
 * on-screen text (for the deterministic text checks). Violations are hard issues.
 */
export async function vision(
  llm: Llm,
  banned: CitedRule[],
  content: { frames?: Frame[]; sceneJson?: string },
): Promise<{ issues: PoliceIssue[]; texts: { where: string; text: string }[] }> {
  const parts: LlmPart[] = [
    { text: `Banned elements (Brand Rules):\n${ruleList(banned) || "(none)"}` },
    ...(content.sceneJson ? [{ text: `Scene spec:\n${content.sceneJson}` }] : []),
    ...frameParts(content.frames ?? []),
  ];
  const a = await llm.json<VisionAnswer>({
    task: VISION_TASK,
    tier: "pro",
    system:
      "You check visual content for a brand. List a violation only when a banned element is clearly visible in a frame " +
      "(or clearly described in the scene spec); say where (the frame label) and give one concrete fix. " +
      "Also transcribe every piece of on-screen text exactly as written, with its frame label.",
    parts,
    schema: VISION_SCHEMA,
  });
  const byId = new Map(banned.map((r) => [r.id, r]));
  const issues = (a.violations ?? []).flatMap((v) => {
    const r = byId.get(String(v.rule_id).trim());
    return r ? [cite(r, "hard", `${v.where}: ${v.evidence}. ${v.fix}`.trim())] : [];
  });
  return { issues, texts: (a.texts ?? []).filter((t) => t.text?.trim()) };
}
