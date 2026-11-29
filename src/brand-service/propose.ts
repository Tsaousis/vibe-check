import { curate } from "@/agents/curator";
import type { BrandStore } from "@/brand-store";
import { formatSourceTag, setFrontmatterField, stripSourceTags, type BrandFile, type BrandId, type FileChange, type Proposal, type ProposalTrigger, type Rule } from "@/domain";
import type { BrandServiceDeps } from "./index";
import { recordProposal } from "./record";
import type { ProposeInput } from "./types";

/**
 * propose: runs the Curator on a message and records a pending Proposal with the File
 * changes, affected Skills and conflicting Exemplary work. Returns null when the message
 * doesn't state taste (small talk), so callers can stay quiet.
 */
export async function propose(
  deps: Pick<BrandServiceDeps, "store" | "llm">,
  brand: BrandId,
  trigger: ProposalTrigger,
  input: ProposeInput,
): Promise<Proposal | null> {
  const { store, llm } = deps;
  const files = await currentFiles(store, brand);
  if (files.length === 0) throw new Error(`Brand ${brand} has no Files`);
  const name = brandName(brand, files);
  const decision = await curate(llm, {
    brandName: name,
    files,
    message: input.text,
    author: input.author ?? "someone",
    mentioned: input.context?.mentioned === true,
  });
  if (!decision.isTaste) return null;

  const rules: Rule[] = decision.rules.map((r) => ({ text: r.text, path: r.path, sources: [input.source] }));
  const replaces = Object.fromEntries(decision.rules.filter((r) => r.replaces).map((r) => [r.text, r.replaces!]));
  return recordProposal(store, {
    brand,
    trigger,
    summary: decision.summary,
    rules,
    changes: await buildChanges(store, brand, rules, replaces),
    affectedSkills: decision.affectedSkills,
    conflictingExemplary: decision.conflictingExemplary.map((c) => c.path),
    source: input.source,
    context: {
      ...input.context,
      brandName: name,
      text: input.text,
      author: input.author,
      replaces,
      conflictReasons: Object.fromEntries(decision.conflictingExemplary.map((c) => [c.path, c.why])),
    },
  });
}

export async function currentFiles(store: BrandStore, brand: BrandId): Promise<BrandFile[]> {
  const entries = await store.listFiles(brand);
  const files = await Promise.all(entries.map((e) => store.readFile(brand, e.path)));
  return files.filter((f): f is BrandFile => f !== null);
}

/** "Arbio" from README.md's first heading, else the capitalised id. */
export function brandName(brand: BrandId, files: BrandFile[]): string {
  const readme = files.find((f) => f.path === "README.md")?.content ?? "";
  return readme.match(/^#\s+(.+)$/m)?.[1].trim() ?? brand.charAt(0).toUpperCase() + brand.slice(1);
}

/** One FileChange per File: each Rule becomes a sourced bullet (or replaces the Rule it updates). */
export async function buildChanges(
  store: BrandStore,
  brand: BrandId,
  rules: Rule[],
  replaces: Record<string, string> = {},
): Promise<FileChange[]> {
  const byPath = new Map<string, Rule[]>();
  for (const r of rules) {
    if (!r.path) throw new Error(`Rule "${r.text}" has no path`);
    byPath.set(r.path, [...(byPath.get(r.path) ?? []), r]);
  }
  const changes: FileChange[] = [];
  for (const [path, group] of byPath) {
    const current = await store.readFile(brand, path);
    let content = current?.content ?? newFile(path);
    for (const r of group) content = addRule(content, ruleLine(r), replaces[r.text]);
    changes.push({ path, content: touchUpdated(content), baseVersion: current?.version });
  }
  return changes;
}

export function ruleLine(rule: Rule): string {
  return `- ${rule.text} ${rule.sources.map(formatSourceTag).join(" ")}`.trimEnd();
}

/** Replaces the line holding `replaces`, else appends to the "## Rules" section (created if missing). */
export function addRule(content: string, line: string, replaces?: string): string {
  const lines = content.replace(/\s+$/, "").split("\n");
  if (replaces) {
    const needle = stripSourceTags(replaces).toLowerCase();
    const i = lines.findIndex((l) => needle && l.toLowerCase().includes(needle));
    if (i >= 0) {
      lines[i] = line;
      return lines.join("\n") + "\n";
    }
  }
  const heading = lines.findIndex((l) => /^##\s+rules\b/i.test(l));
  if (heading < 0) return [...lines, "", "## Rules", "", line].join("\n") + "\n";
  let end = heading + 1;
  for (let i = heading + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]); i++) {
    if (lines[i].trim()) end = i + 1;
  }
  if (end === heading + 1) lines.splice(end, 0, "", line);
  else lines.splice(end, 0, line);
  return lines.join("\n") + "\n";
}

function newFile(path: string): string {
  const title = path.split("/").pop()!.replace(/\.md$/, "").replace(/[-_]/g, " ");
  return `---\nhow_to_use: Apply these Rules to everything the Brand publishes.\nconfidence: high\nupdated: ${today()}\n---\n\n# ${title.charAt(0).toUpperCase() + title.slice(1)}\n`;
}

function touchUpdated(content: string): string {
  return setFrontmatterField(content, "updated", today());
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
