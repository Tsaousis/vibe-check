import type { Llm } from "@/ai";
import type { BrandFile, FilePath } from "@/domain";

/**
 * Curator: turns what people say into Proposals. It decides whether a message states taste
 * and, if so, which Rules it adds, which Files they belong in, which Skills must be
 * regenerated and which Exemplary work now breaks them. It never writes Files itself.
 */

export interface CuratorRule {
  /** The Rule as one plain sentence (or two), without a source tag. */
  text: string;
  /** File the Rule belongs in, e.g. "identity/imagery.md". */
  path: FilePath;
  /** Existing Rule text this one replaces, if any. */
  replaces?: string;
}

export interface CuratorDecision {
  isTaste: boolean;
  /** Short, friendly reply for when the bot was mentioned but there is nothing to add. */
  reply: string;
  /** e.g. "Add 2 rules: no guest faces, no alcohol". */
  summary: string;
  rules: CuratorRule[];
  affectedSkills: FilePath[];
  conflictingExemplary: { path: FilePath; why: string }[];
}

export interface CuratorInput {
  /** Display name of the Brand, e.g. "Arbio". */
  brandName: string;
  /** Current Files of the Brand home. */
  files: BrandFile[];
  /** The message, as written. */
  message: string;
  /** Who said it (display name). */
  author: string;
  /** Whether the message mentions Vibe Check directly. */
  mentioned: boolean;
}

const SYSTEM = `You are the Curator of Vibe Check, the Brand home every AI agent reads before making anything public.
You read what people at the company say (Slack messages, feedback) and decide whether it states the Brand's taste:
a lasting rule about how the Brand does or doesn't do something (what to show, say, avoid, prefer).
Small talk, logistics, questions, one-off tasks, jokes and status updates are NOT taste.
Decisions count as taste even when informal, emotional or missing specs: "X is now approved", "we're dropping Y",
"I hate the green", "no more Z on TikTok". Never reject a decision because it lacks hex codes or official specifications.
A colour approved or banned (for a channel or everywhere) is a Rule: name the colour (with its hex if the Brand home has one)
and the channel, and set "replaces" when it contradicts an existing Rule.

If it states taste:
- Split it into separate Rules, one per idea. Each Rule is one or two short, plain, imperative sentences an agent can follow
  (e.g. "Never show guests' faces. Staff from behind or hands only." / "No alcohol in any visual or copy.").
  Keep the author's intent; don't add requirements they didn't state. Never include source tags.
- Put each Rule in the single best existing File (path exactly as listed). Visual rules go to identity files
  (identity/imagery.md for photos and video), wording to voice files. Only invent a new path if nothing fits.
- If a Rule replaces or contradicts an existing Rule, set "replaces" to that Rule's text.
- affectedSkills: every skills/*/SKILL.md whose output the Rules constrain (visual rules affect every visual channel).
- conflictingExemplary: every exemplary/ File whose content breaks a new Rule, with a short reason.
Return JSON only.`;

const SCHEMA = {
  type: "object",
  properties: {
    isTaste: { type: "boolean" },
    reply: { type: "string" },
    summary: { type: "string" },
    rules: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, path: { type: "string" }, replaces: { type: "string" } },
        required: ["text", "path"],
      },
    },
    affectedSkills: { type: "array", items: { type: "string" } },
    conflictingExemplary: {
      type: "array",
      items: { type: "object", properties: { path: { type: "string" }, why: { type: "string" } }, required: ["path", "why"] },
    },
  },
  required: ["isTaste", "reply", "summary", "rules", "affectedSkills", "conflictingExemplary"],
};

export function curatorPrompt(input: CuratorInput): string {
  const home = input.files
    .filter((f) => !f.path.startsWith("taste-log"))
    .map((f) => `=== ${f.path} ===\n${f.content.trim()}`)
    .join("\n\n");
  return [
    `Brand: ${input.brandName}`,
    `Brand home Files:\n\n${home}`,
    `---`,
    `Message from ${input.author}${input.mentioned ? " (addressed to Vibe Check directly)" : " (seen in a watched channel, not addressed to Vibe Check)"}:`,
    `"""${input.message}"""`,
    ``,
    `Does this message state the Brand's taste? If not, set isTaste false, rules [] and write a one-line reply.`,
  ].join("\n");
}

/** Asks Gemini for a decision and keeps only what points at real Files. */
export async function curate(llm: Llm, input: CuratorInput): Promise<CuratorDecision> {
  const raw = await llm.generate({
    tier: "flash",
    system: SYSTEM,
    prompt: curatorPrompt(input),
    json: true,
    responseSchema: SCHEMA,
    temperature: 0.2,
  });
  return sanitize(parseJson(raw), input.files);
}

function parseJson(raw: string): Partial<CuratorDecision> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(cleaned) as Partial<CuratorDecision>;
  } catch {
    throw new Error(`Curator returned invalid JSON: ${raw.slice(0, 200)}`);
  }
}

const SAFE_PATH = /^[a-z0-9][a-z0-9/_.-]*\.md$/;

/** Lowercase Markdown path in the Brand home, no `..`/empty segments (the model picks the path). */
function isSafePath(p: string): boolean {
  return SAFE_PATH.test(p) && p.split("/").every((seg) => seg && seg !== "." && seg !== "..");
}

export function sanitize(d: Partial<CuratorDecision>, files: BrandFile[]): CuratorDecision {
  const paths = new Set(files.map((f) => f.path));
  const skills = files.map((f) => f.path).filter((p) => /^skills\/[^/]+\/SKILL\.md$/.test(p));
  const rules = (d.rules ?? [])
    .map((r) => ({ ...r, text: (r.text ?? "").replace(/\[src:[^\]]*\]/g, "").trim(), path: (r.path ?? "").replace(/^\/+/, "") }))
    .filter((r) => r.text && isSafePath(r.path) && !r.path.startsWith("skills/") && !r.path.startsWith("exemplary/"))
    .map((r) => (r.replaces ? r : { text: r.text, path: r.path }));
  const isTaste = Boolean(d.isTaste) && rules.length > 0;
  let affectedSkills = (d.affectedSkills ?? []).filter((p) => skills.includes(p));
  if (isTaste && affectedSkills.length === 0) affectedSkills = skills;
  return {
    isTaste,
    reply: d.reply?.trim() || "Nothing to add to the Brand home here.",
    summary: d.summary?.trim() || `Add ${rules.length} rule${rules.length === 1 ? "" : "s"}`,
    rules: isTaste ? rules : [],
    affectedSkills: isTaste ? [...new Set(affectedSkills)] : [],
    conflictingExemplary: isTaste
      ? (d.conflictingExemplary ?? []).filter((c) => c.path?.startsWith("exemplary/") && paths.has(c.path))
      : [],
  };
}
