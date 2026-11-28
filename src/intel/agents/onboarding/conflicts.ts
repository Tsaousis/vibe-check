import type { BrandStore } from "@/intel/brand-store";
import type { BrandId, SourceTag } from "@/intel/types";
import { formatSourceTag, parseFile, serializeFile } from "@/intel/markdown";
import type { ConflictDraft } from "./schema";
import type { Grounding } from "./render";
import { BRAND_FILES } from "./render";

export const CONFLICTS_PATH = "conflicts.md";
export const MAX_QUESTIONS = 3;

export interface ConflictOption {
  label: string;
  rule: string;
  /** Source tags as `kind:detail`. */
  sources: string[];
}

export interface Conflict {
  id: string;
  topic: string;
  path: string;
  question: string;
  options: ConflictOption[];
  status: "open" | "resolved";
  answer?: string;
  resolved_by?: string;
  resolved_at?: string;
}

const tagFromKey = (k: string): SourceTag => {
  const i = k.indexOf(":");
  return { kind: k.slice(0, i) as SourceTag["kind"], detail: k.slice(i + 1) };
};

/** At most three Conflicts, each with real Sources and at least two options. */
export function groundConflicts(drafts: ConflictDraft[] | undefined, g: Grounding): Conflict[] {
  const out: Conflict[] = [];
  for (const d of drafts ?? []) {
    const options = (d.options ?? [])
      .map((o) => ({ label: o.label?.trim(), rule: o.rule?.replace(/\[src:[^\]]*\]/g, "").trim(), sources: (o.sources ?? []).filter((s) => g.tags.has(s)) }))
      .filter((o) => o.label && o.rule);
    if (!d.question?.trim() || options.length < 2 || !options.some((o) => o.sources.length)) continue;
    const path = d.path in BRAND_FILES && d.path !== "README.md" ? d.path : "voice/tone.md";
    out.push({ id: `c${out.length + 1}`, topic: d.topic?.trim() || d.question.trim(), path, question: d.question.trim(), options, status: "open" });
    if (out.length === MAX_QUESTIONS) break;
  }
  return out;
}

export const conflictSources = (c: Conflict): SourceTag[] => [...new Set(c.options.flatMap((o) => o.sources))].map(tagFromKey);

export function renderConflicts(conflicts: Conflict[], updated: string): string {
  const body = [
    "# Conflicts",
    "Places where Sources disagree. Agents must not apply either side of an open Conflict; a human settles it.",
    ...conflicts.map((c) =>
      [
        `## ${c.id} · ${c.topic} (${c.status})`,
        c.question,
        ...c.options.map((o, i) => `${i + 1}. **${o.label}**: ${o.rule} (Sources: ${o.sources.join(", ") || "none"})`),
        c.status === "resolved" ? `Settled by ${c.resolved_by} on ${c.resolved_at}: ${c.answer}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
  ].join("\n\n");
  return serializeFile(
    {
      how_to_use: "Open Conflicts between Sources. Never apply either side of an open Conflict; ask a human instead.",
      confidence: 1,
      updated,
      conflicts,
    },
    `${body}\n`,
  );
}

export async function readConflicts(store: BrandStore, brand: BrandId): Promise<Conflict[]> {
  const f = await store.readFile(brand, CONFLICTS_PATH);
  if (!f) return [];
  return ((parseFile(f.content).frontmatter.conflicts as Conflict[] | undefined) ?? []).map((c) => ({ ...c }));
}

function appendRule(content: string | undefined, path: string, line: string, updated: string): string {
  const { frontmatter, body } = content
    ? parseFile(content)
    : { frontmatter: { how_to_use: BRAND_FILES[path]?.how_to_use ?? "Read before making anything public.", confidence: 0.5, updated }, body: `# ${BRAND_FILES[path]?.title ?? path}\n` };
  const lines = body.replace(/\s+$/, "").split("\n");
  const h = lines.findIndex((l) => /^##\s+Rules\s*$/.test(l));
  if (h === -1) {
    lines.push("", "## Rules", "", line);
  } else {
    let at = h + 1;
    for (let i = h + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) if (/^\s*[-*]\s/.test(lines[i])) at = i + 1;
    if (at === h + 1) lines.splice(at, 0, "", line);
    else lines.splice(at, 0, line);
  }
  const confidence = Math.max(typeof frontmatter.confidence === "number" ? frontmatter.confidence : 0, 0.8);
  return serializeFile({ ...frontmatter, confidence, updated }, `${lines.join("\n")}\n`);
}

export interface AnswerConflictInput {
  brand: BrandId;
  id: string;
  /** An option label, a 1-based option number, or free text for a custom Rule. */
  answer: string;
  /** Who answered; becomes the `[src: human:<by>]` tag. */
  by?: string;
}

/** Settle a Conflict: the chosen Rule is written as a new Version of its File with a human Source. */
export async function answerConflict(
  deps: { store: BrandStore; now?: () => Date },
  { brand, id, answer, by = "head-of-brand" }: AnswerConflictInput,
) {
  const now = (deps.now ?? (() => new Date()))();
  const conflicts = await readConflicts(deps.store, brand);
  const c = conflicts.find((x) => x.id === id);
  if (!c) throw new Error(`No Conflict "${id}" for Brand "${brand}"`);
  if (c.status === "resolved") throw new Error(`Conflict "${id}" is already resolved`);
  const a = answer.trim();
  const option = c.options.find((o, i) => o.label.toLowerCase() === a.toLowerCase() || String(i + 1) === a);
  const rule = option?.rule ?? a;
  const tags = [{ kind: "human" as const, detail: by }, ...(option?.sources ?? []).map(tagFromKey)];
  const line = `- ${rule} ${tags.map(formatSourceTag).join(" ")}`;
  const updated = now.toISOString().slice(0, 10);
  const target = await deps.store.readFile(brand, c.path);
  const version = await deps.store.writeFile({
    brand,
    path: c.path,
    content: appendRule(target?.content, c.path, line, updated),
    source: `conflict:${id}`,
    author: by,
  });
  Object.assign(c, { status: "resolved", answer: option?.label ?? a, resolved_by: by, resolved_at: now.toISOString() });
  await deps.store.writeFile({ brand, path: CONFLICTS_PATH, content: renderConflicts(conflicts, updated), source: `conflict:${id}`, author: by });
  return { path: c.path, version: version.version, rule: line };
}
