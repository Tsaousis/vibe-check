import { createHash } from "node:crypto";
import type { BrandStore } from "@/intel/brand-store";
import type { Llm, LlmPart, LlmTier } from "@/intel/llm";
import { formatSourceTag, serializeFile } from "@/intel/markdown";
import type { BrandId, SourceTag } from "@/intel/types";
import type { Conflict } from "./conflicts";
import type { Grounding } from "./render";
import {
  ATOM_EXTRACTION_SCHEMA,
  ATOM_KINDS,
  ATOM_RESOLUTION_SCHEMA,
  ATOM_VERIFICATION_SCHEMA,
  BRAND_PILLARS,
  COMPILER_SYSTEM,
  STABILITIES,
  type AtomExtraction,
  type AtomKind,
  type AtomResolution,
  type AtomVerification,
  type BrandAtom,
  type BrandAtomDraft,
  type BrandPillar,
  type ResolutionGroup,
  type Stability,
} from "./compiler-schema";

const COMPILER_SOURCE = "onboarding:brand-compiler";
const COMPILER_AUTHOR = "brand-compiler";
export const GRAPH_PATH = ".system/brand-graph.json";
export const PILLAR_LABELS: Record<BrandPillar, string> = {
  dna: "DNA",
  strategy: "Strategy",
  identity: "Identity",
  expression: "Expression",
  activation: "Activation",
};
const PILLAR_USE: Record<BrandPillar, string> = {
  dna: "Use this to understand the Brand's enduring purpose, beliefs, values and personality.",
  strategy: "Use this to understand the audience, category, positioning, promise and Brand architecture.",
  identity: "Use this to make the Brand recognizable through its visual, verbal, motion and sound systems.",
  expression: "Use this to apply the Brand's voice, messaging, storytelling, composition and behavior.",
  activation: "Use this for current campaigns, collaborations, offers and approved executions.",
};
const TOPIC_ALIASES: Record<string, string> = {
  colour: "colors",
  colours: "colors",
  color: "colors",
  type: "typography",
  fonts: "typography",
  font: "typography",
  tone: "voice",
  "tone of voice": "voice",
  logo: "logo",
  logos: "logo",
  photography: "imagery",
  illustration: "imagery",
  animations: "motion",
  campaign: "campaigns",
  offer: "offers",
};

export interface BrandGraph {
  version: 1;
  brand: BrandId;
  brand_name: string;
  generated_at: string;
  atoms: BrandAtom[];
}

export interface CompileBrandInput {
  store: BrandStore;
  llm: Llm;
  brand: BrandId;
  grounding: Grounding;
  parts: LlmPart[];
  updated: string;
  generatedAt: string;
  tier?: LlmTier;
}

export interface CompileBrandResult {
  files: Map<string, string>;
  written: Map<string, string>;
  conflicts: Conflict[];
  graph: BrandGraph;
  deleted: string[];
}

const cleanText = (value: unknown, max = 500) =>
  typeof value === "string" ? value.replace(/\[src:[^\]]*\]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";

const slug = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "overview";

const normalizedTopic = (value: string) => {
  const clean = cleanText(value, 80).toLowerCase();
  return TOPIC_ALIASES[clean] ?? slug(clean);
};

const normalizedStatement = (value: string) =>
  cleanText(value)
    .toLowerCase()
    .replace(/[“”"'`]/g, "")
    .replace(/[^\p{L}\p{N}#%]+/gu, " ")
    .trim();

const tagFromKey = (key: string): SourceTag => {
  const i = key.indexOf(":");
  return { kind: key.slice(0, i) as SourceTag["kind"], detail: key.slice(i + 1) };
};

const atomId = (atom: Pick<BrandAtomDraft, "pillar" | "topic" | "kind" | "statement">) =>
  `a-${createHash("sha256").update(`${atom.pillar}\n${atom.topic}\n${atom.kind}\n${normalizedStatement(atom.statement)}`).digest("hex").slice(0, 12)}`;

const unique = <T>(values: T[]) => [...new Set(values)];

const confidence = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;

const isPillar = (value: unknown): value is BrandPillar => BRAND_PILLARS.includes(value as BrandPillar);
const isKind = (value: unknown): value is AtomKind => ATOM_KINDS.includes(value as AtomKind);
const isStability = (value: unknown): value is Stability => STABILITIES.includes(value as Stability);

export function groundAtoms(extraction: Partial<AtomExtraction> | undefined, grounding: Grounding): BrandAtom[] {
  const atoms: BrandAtom[] = [];
  for (const raw of extraction?.atoms ?? []) {
    if (!isPillar(raw.pillar) || !isKind(raw.kind) || !isStability(raw.stability)) continue;
    const statement = cleanText(raw.statement);
    const topic = normalizedTopic(raw.topic);
    const sources = unique((raw.sources ?? []).map((s) => cleanText(s, 300)).filter((s) => grounding.tags.has(s)));
    if (!statement || !sources.length) continue;
    const value = cleanText(raw.value, 200) || undefined;
    if (raw.pillar === "identity" && topic === "colors" && value) {
      const normalized = value.toUpperCase();
      if (/^#[0-9A-F]{3,8}$/.test(normalized) && !grounding.palette.some((swatch) => swatch.hex.toUpperCase() === normalized)) continue;
    }
    if (raw.pillar === "identity" && topic === "typography" && value) {
      if (!grounding.fonts.some((font) => font.family.toLowerCase() === value.toLowerCase())) continue;
    }
    const atom: BrandAtom = {
      pillar: raw.pillar,
      topic,
      kind: raw.kind,
      statement,
      value,
      entities: unique((raw.entities ?? []).map((e) => cleanText(e, 100)).filter(Boolean)),
      relationships: (raw.relationships ?? [])
        .map((r) => ({ predicate: cleanText(r.predicate, 80), target: cleanText(r.target, 120) }))
        .filter((r) => r.predicate && r.target),
      sources,
      confidence: confidence(raw.confidence),
      stability: raw.stability,
      id: "",
    };
    atom.id = atomId(atom);
    atoms.push(atom);
  }
  return dedupeExact(atoms);
}

function mergeAtoms(atoms: BrandAtom[], statement = atoms[0]?.statement ?? ""): BrandAtom {
  const stabilityRank: Record<Stability, number> = { slow: 0, medium: 1, fast: 2 };
  const fastest = [...atoms].sort((a, b) => stabilityRank[b.stability] - stabilityRank[a.stability])[0]?.stability ?? "medium";
  const merged: BrandAtom = {
    ...atoms[0],
    statement: cleanText(statement) || atoms[0].statement,
    sources: unique(atoms.flatMap((a) => a.sources)),
    entities: unique(atoms.flatMap((a) => a.entities)),
    relationships: [
      ...new Map(atoms.flatMap((a) => a.relationships).map((r) => [`${r.predicate.toLowerCase()}\n${r.target.toLowerCase()}`, r])).values(),
    ],
    confidence: Math.max(...atoms.map((a) => a.confidence)),
    stability: fastest,
  };
  merged.id = atomId(merged);
  return merged;
}

export function dedupeExact(atoms: BrandAtom[]): BrandAtom[] {
  const grouped = new Map<string, BrandAtom[]>();
  for (const atom of atoms) {
    const key = `${atom.pillar}\n${atom.topic}\n${atom.kind}\n${normalizedStatement(atom.statement)}`;
    grouped.set(key, [...(grouped.get(key) ?? []), atom]);
  }
  return [...grouped.values()].map((group) => mergeAtoms(group));
}

function safeResolutionGroups(resolution: Partial<AtomResolution> | undefined, atoms: BrandAtom[]): ResolutionGroup[] {
  const known = new Set(atoms.map((a) => a.id));
  const used = new Set<string>();
  const out: ResolutionGroup[] = [];
  for (const raw of resolution?.groups ?? []) {
    const ids = unique((raw.atom_ids ?? []).filter((id) => known.has(id) && !used.has(id)));
    if (ids.length < 2 || (raw.relation !== "same" && raw.relation !== "conflict")) continue;
    const selected = ids.map((id) => atoms.find((a) => a.id === id)!);
    if (selected.some((a) => a.pillar !== selected[0].pillar)) continue;
    ids.forEach((id) => used.add(id));
    out.push({
      atom_ids: ids,
      relation: raw.relation,
      canonical_statement: cleanText(raw.canonical_statement) || selected[0].statement,
      reason: cleanText(raw.reason, 300),
    });
  }
  return out;
}

function pathFor(pillar: BrandPillar, topic: string, splitTopics: Set<string>): string {
  return splitTopics.has(`${pillar}:${topic}`) ? `${pillar}/${slug(topic)}.md` : `${pillar}/README.md`;
}

/** The compiled File each atom is rendered into, keyed by atom id. */
export function compiledPaths(atoms: BrandAtom[]): Map<string, string> {
  const splits = topicSplits(atoms);
  return new Map(atoms.map((atom) => [atom.id, pathFor(atom.pillar, atom.topic, splits)]));
}

export interface AcceptedRule {
  text: string;
  /** Brand home path the Rule was written to, e.g. "expression/imagery.md". */
  path?: string;
  /** Source keys as `kind:detail`. */
  sources: string[];
  /** Rule text this one replaces. */
  replaces?: string;
}

/**
 * The Brand graph after a human accepted these Rules: replaced atoms are removed and each Rule
 * becomes a rule atom under the pillar/topic of its path. Returns null when nothing changes.
 */
export function applyAcceptedRules(graph: BrandGraph, rules: AcceptedRule[], generatedAt: string): BrandGraph | null {
  const replaced = new Set(rules.filter((r) => r.replaces).map((r) => normalizedStatement(r.replaces!)));
  const kept = graph.atoms.filter((atom) => !replaced.has(normalizedStatement(atom.statement)));
  const added: BrandAtom[] = [];
  for (const rule of rules) {
    const [first, file] = (rule.path ?? "").split("/");
    const old = graph.atoms.find((atom) => rule.replaces && normalizedStatement(atom.statement) === normalizedStatement(rule.replaces));
    const pillar = old?.pillar ?? (isPillar(first) ? first : undefined);
    const statement = cleanText(rule.text);
    if (!pillar || !statement || !rule.sources.length) continue;
    const name = file?.replace(/\.md$/, "");
    const topic = old?.topic ?? (name && name.toLowerCase() !== "readme" ? normalizedTopic(name) : "overview");
    const atom: BrandAtom = {
      pillar,
      topic,
      kind: "rule",
      statement,
      entities: old?.entities ?? [],
      relationships: [],
      sources: unique(rule.sources),
      confidence: 1,
      stability: old?.stability ?? "medium",
      id: "",
    };
    atom.id = atomId(atom);
    added.push(atom);
  }
  if (kept.length === graph.atoms.length && !added.length) return null;
  return { ...graph, generated_at: generatedAt, atoms: dedupeExact([...kept, ...added]) };
}

export function resolveAtoms(
  atoms: BrandAtom[],
  resolution: Partial<AtomResolution> | undefined,
): { atoms: BrandAtom[]; conflicts: Conflict[]; conflictedIds: Set<string> } {
  const groups = safeResolutionGroups(resolution, atoms);
  const consumed = new Set<string>();
  const conflictedIds = new Set<string>();
  const resolved: BrandAtom[] = [];
  const conflicts: Conflict[] = [];
  const splits = topicSplits(atoms);
  for (const group of groups) {
    const selected = group.atom_ids.map((id) => atoms.find((a) => a.id === id)!);
    selected.forEach((a) => consumed.add(a.id));
    if (group.relation === "same") {
      resolved.push(mergeAtoms(selected, group.canonical_statement));
      continue;
    }
    selected.forEach((a) => conflictedIds.add(a.id));
    if (conflicts.length >= 3) continue;
    // Both sides stay in the graph for Change Review; Files and Brand context leave them out while open.
    resolved.push(...selected);
    const topic = selected[0].topic;
    conflicts.push({
      id: `c-${createHash("sha1").update(group.atom_ids.join("|")).digest("hex").slice(0, 8)}`,
      topic,
      path: pathFor(selected[0].pillar, topic, splits),
      question: `Which ${topic.replace(/-/g, " ")} direction should the Brand follow?`,
      options: selected.map((a) => ({
        label: a.statement,
        rule: a.statement,
        sources: a.sources,
      })),
      status: "open",
    });
  }
  resolved.push(...atoms.filter((a) => !consumed.has(a.id)));
  return { atoms: dedupeExact(resolved), conflicts, conflictedIds };
}

function topicSplits(atoms: BrandAtom[]): Set<string> {
  const out = new Set<string>();
  for (const pillar of BRAND_PILLARS) {
    const pillarAtoms = atoms.filter((a) => a.pillar === pillar);
    const topics = unique(pillarAtoms.map((a) => a.topic));
    const shouldSplit = pillar === "identity" || pillar === "expression" || topics.length >= 3 || pillarAtoms.length >= 7;
    if (shouldSplit) topics.forEach((topic) => out.add(`${pillar}:${topic}`));
  }
  return out;
}

function renderAtomLine(atom: BrandAtom): string {
  const value = atom.value && !atom.statement.toLowerCase().includes(atom.value.toLowerCase()) ? ` \`${atom.value}\`` : "";
  const relationships = atom.relationships.length
    ? ` (${atom.relationships.map((r) => `${r.predicate}: ${r.target}`).join("; ")})`
    : "";
  return `- ${atom.statement}${value}${relationships} ${atom.sources.map((s) => formatSourceTag(tagFromKey(s))).join(" ")}`;
}

function renderAtomsFile(path: string, title: string, howToUse: string, atoms: BrandAtom[], updated: string): string {
  const average = atoms.length ? atoms.reduce((sum, atom) => sum + atom.confidence, 0) / atoms.length : 0;
  const stability = unique(atoms.map((a) => a.stability));
  const entities = unique(atoms.flatMap((a) => a.entities)).slice(0, 30);
  const sections = ATOM_KINDS.flatMap((kind) => {
    const matching = atoms.filter((atom) => atom.kind === kind);
    if (!matching.length) return [];
    const label: Record<AtomKind, string> = { fact: "Facts", rule: "Rules", example: "Examples", relationship: "Connections" };
    return [`## ${label[kind]}\n\n${matching.map(renderAtomLine).join("\n")}`];
  });
  return serializeFile(
    {
      how_to_use: howToUse,
      confidence: Number(average.toFixed(2)),
      updated,
      stability: stability.length === 1 ? stability[0] : "mixed",
      entities,
    },
    `# ${title}\n\n${sections.join("\n\n") || "No grounded Brand knowledge was found for this section."}\n`,
  );
}

export function renderCompiledFiles(brandName: string, atoms: BrandAtom[], updated: string): Map<string, string> {
  const files = new Map<string, string>();
  const splits = topicSplits(atoms);
  const activePillars = [...BRAND_PILLARS];
  const overviewAtoms = activePillars.flatMap((pillar) => atoms.filter((atom) => atom.pillar === pillar).slice(0, 2));
  const table = activePillars.map((pillar) => `| [${PILLAR_LABELS[pillar]}](${pillar}/README.md) | ${PILLAR_USE[pillar]} |`).join("\n");
  files.set(
    "README.md",
    serializeFile(
      {
        how_to_use: "Start here for the shortest grounded view of the Brand, then open the relevant pillar.",
        confidence: overviewAtoms.length ? Number((overviewAtoms.reduce((sum, atom) => sum + atom.confidence, 0) / overviewAtoms.length).toFixed(2)) : 0,
        updated,
        stability: "mixed",
      },
      `# ${brandName}\n\n## Brand spine\n\n| Pillar | What it contains |\n|---|---|\n${table}\n\n## Grounded overview\n\n${overviewAtoms.map(renderAtomLine).join("\n")}\n`,
    ),
  );

  for (const pillar of activePillars) {
    const pillarAtoms = atoms.filter((atom) => atom.pillar === pillar);
    const topics = unique(pillarAtoms.map((atom) => atom.topic));
    const split = topics.some((topic) => splits.has(`${pillar}:${topic}`));
    if (!split) {
      files.set(`${pillar}/README.md`, renderAtomsFile(`${pillar}/README.md`, PILLAR_LABELS[pillar], PILLAR_USE[pillar], pillarAtoms, updated));
      continue;
    }
    const index = topics
      .map((topic) => `- [${topic.replace(/-/g, " ")}](${slug(topic)}.md): ${pillarAtoms.filter((atom) => atom.topic === topic).length} grounded atoms`)
      .join("\n");
    files.set(
      `${pillar}/README.md`,
      serializeFile(
        {
          how_to_use: PILLAR_USE[pillar],
          confidence: Number((pillarAtoms.reduce((sum, atom) => sum + atom.confidence, 0) / pillarAtoms.length).toFixed(2)),
          updated,
          stability: "mixed",
        },
        `# ${PILLAR_LABELS[pillar]}\n\n## Topics\n\n${index}\n`,
      ),
    );
    for (const topic of topics) {
      const topicAtoms = pillarAtoms.filter((atom) => atom.topic === topic);
      files.set(
        pathFor(pillar, topic, splits),
        renderAtomsFile(pathFor(pillar, topic, splits), topic.replace(/(^|-)\w/g, (m) => m.replace("-", " ").toUpperCase()), PILLAR_USE[pillar], topicAtoms, updated),
      );
    }
  }
  return files;
}

function stripVolatile(content: string) {
  return content.replace(/^updated:\s*.*$/m, "updated: <stable>");
}

export function parseGraph(content: string | undefined): BrandGraph | null {
  if (!content) return null;
  try {
    const parsed = JSON.parse(content) as BrandGraph;
    return parsed?.version === 1 && Array.isArray(parsed.atoms) ? parsed : null;
  } catch {
    return null;
  }
}

function mergeWithExisting(current: BrandAtom[], existing: BrandAtom[], sourceKeys: Set<string>): BrandAtom[] {
  const retained = existing.filter((atom) => !atom.sources.some((source) => sourceKeys.has(source)));
  return dedupeExact([...retained, ...current]);
}

function resolutionPrompt(atoms: BrandAtom[]): string {
  return JSON.stringify(
    atoms.map(({ id, pillar, topic, kind, statement, value, sources }) => ({ id, pillar, topic, kind, statement, value, sources })),
    null,
    2,
  );
}

function verificationPrompt(atoms: BrandAtom[]): string {
  return `Candidate atoms:\n${JSON.stringify(
    atoms.map(({ id, statement, sources }) => ({ id, statement, sources })),
    null,
    2,
  )}`;
}

export function keepVerifiedAtoms(atoms: BrandAtom[], verification: Partial<AtomVerification> | undefined): BrandAtom[] {
  const supported = new Set((verification?.verdicts ?? []).filter((verdict) => verdict.supported).map((verdict) => verdict.atom_id));
  return atoms.filter((atom) => supported.has(atom.id));
}

export async function compileBrand(input: CompileBrandInput): Promise<CompileBrandResult> {
  const tier = input.tier ?? "pro";
  const extraction = await input.llm.json<AtomExtraction>({
    task: "onboarding.atoms",
    tier,
    system: COMPILER_SYSTEM.extract,
    parts: input.parts,
    schema: ATOM_EXTRACTION_SCHEMA,
  });
  const grounded = groundAtoms(extraction, input.grounding);
  if (!grounded.length) throw new Error("Brand compiler found no grounded atoms");
  const verification = await input.llm.json<AtomVerification>({
    task: "onboarding.verify",
    tier,
    system: COMPILER_SYSTEM.verify,
    parts: [...input.parts, { text: verificationPrompt(grounded) }],
    schema: ATOM_VERIFICATION_SCHEMA,
  });
  const verified = keepVerifiedAtoms(grounded, verification);
  if (!verified.length) throw new Error("Brand compiler verifier rejected every atom");

  const previousGraphFile = await input.store.readFile(input.brand, GRAPH_PATH);
  const previousGraph = parseGraph(previousGraphFile?.content);
  const merged = mergeWithExisting(verified, previousGraph?.atoms ?? [], new Set(input.grounding.tags.keys()));
  const resolution = await input.llm.json<AtomResolution>({
    task: "onboarding.resolve",
    tier,
    system: COMPILER_SYSTEM.resolve,
    parts: [{ text: resolutionPrompt(merged) }],
    schema: ATOM_RESOLUTION_SCHEMA,
  });
  const resolved = resolveAtoms(merged, resolution);
  const cleanAtoms = resolved.atoms.filter((atom) => !resolved.conflictedIds.has(atom.id));
  const brandName = cleanText(extraction.brand_name, 120) || previousGraph?.brand_name || input.brand;
  const graph: BrandGraph = {
    version: 1,
    brand: input.brand,
    brand_name: brandName,
    generated_at: input.generatedAt,
    atoms: resolved.atoms,
  };
  const files = renderCompiledFiles(brandName, cleanAtoms, input.updated);
  files.set(GRAPH_PATH, `${JSON.stringify(graph, null, 2)}\n`);

  const written = new Map<string, string>();
  for (const [path, content] of files) {
    const current = await input.store.readFile(input.brand, path);
    if (current && stripVolatile(current.content) === stripVolatile(content)) continue;
    await input.store.writeFile({ brand: input.brand, path, content, source: COMPILER_SOURCE, author: COMPILER_AUTHOR });
    written.set(path, content);
  }

  const currentPaths = await input.store.listFiles(input.brand);
  const managedPrefixes = [...BRAND_PILLARS.map((pillar) => `${pillar}/`), GRAPH_PATH];
  const obsolete = currentPaths.filter((path) => managedPrefixes.some((prefix) => path === prefix || path.startsWith(prefix)) && !files.has(path));
  for (const path of obsolete) {
    const current = await input.store.readFile(input.brand, path);
    if (current?.source !== COMPILER_SOURCE) continue;
    await input.store.writeFile({ brand: input.brand, path, content: null, source: COMPILER_SOURCE, author: COMPILER_AUTHOR });
  }

  return { files, written, conflicts: resolved.conflicts, graph, deleted: obsolete };
}
