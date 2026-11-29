import { isSourceKind, type BrandId, type RuleSource } from "@/domain";
import {
  compiledPaths,
  GRAPH_PATH,
  PILLAR_LABELS,
  parseGraph,
  readConflicts,
  type BrandAtom,
  type BrandPillar,
} from "@/intel/agents/onboarding";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";
import type { BrandApproval, BrandContext, BrandContextAtom } from "./types";

export const APPROVAL_PATH = ".system/approval.json";
export const BRAND_CONTEXT_DEFAULT_LIMIT = 8;
export const BRAND_CONTEXT_MAX_LIMIT = 20;

const KIND_RANK: Record<BrandAtom["kind"], number> = { rule: 0, fact: 1, example: 2, relationship: 3 };
const STOPWORDS = new Set(["the", "and", "for", "with", "our", "about", "that", "this", "from", "into", "make", "write", "create", "post", "brand"]);

const stem = (t: string) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t);
const terms = (s: string) =>
  [...new Set(s.toLowerCase().normalize("NFKD").split(/[^\p{L}\p{N}#]+/u).filter((t) => t.length > 2 && !STOPWORDS.has(t)).map(stem))];

function parseApproval(content: string | undefined): BrandApproval | null {
  if (!content) return null;
  try {
    const raw = JSON.parse(content) as Record<string, unknown>;
    const version = typeof raw.graph_version === "number" ? raw.graph_version : undefined;
    const generatedAt = typeof raw.graph_generated_at === "string" ? raw.graph_generated_at : undefined;
    if (raw.status !== "approved" || typeof raw.approved_at !== "string" || !raw.approved_at) return null;
    if (typeof raw.approved_by !== "string" || !raw.approved_by || (version === undefined && !generatedAt)) return null;
    return { status: "approved", approved_at: raw.approved_at, approved_by: raw.approved_by, graph_version: version, graph_generated_at: generatedAt };
  } catch {
    return null;
  }
}

function toSource(key: string): RuleSource | null {
  const i = key.indexOf(":");
  const kind = key.slice(0, i);
  return i > 0 && isSourceKind(kind) ? { kind, detail: key.slice(i + 1) } : null;
}

function relevance(atom: BrandAtom, query: string[]): number {
  const fields: [string, number][] = [
    [atom.topic.replace(/-/g, " "), 3],
    [`${atom.pillar} ${PILLAR_LABELS[atom.pillar]}`, 2],
    [atom.statement, 2],
    [[atom.value ?? "", ...atom.entities, ...atom.relationships.map((r) => `${r.predicate} ${r.target}`)].join(" "), 1],
  ];
  const fieldTerms = fields.map(([text, weight]) => [new Set(terms(text)), weight] as const);
  return query.reduce((sum, t) => sum + fieldTerms.reduce((s, [set, weight]) => s + (set.has(t) ? weight : 0), 0), 0);
}

/**
 * Task-relevant grounded atoms from the approved Brand graph, with Sources, Confidence and pillar/path context.
 * Returns nothing unless `.system/approval.json` approves the current graph.
 */
export async function retrieveBrandContext(
  deps: BrandServiceDeps,
  brand: BrandId,
  task: string,
  opts: { limit?: number; pillars?: BrandPillar[]; client?: string; log?: boolean } = {},
): Promise<BrandContext> {
  const limit = Math.min(BRAND_CONTEXT_MAX_LIMIT, Math.max(1, Math.floor(opts.limit ?? BRAND_CONTEXT_DEFAULT_LIMIT)));
  const [approvalFile, graphFile] = await Promise.all([deps.store.readFile(brand, APPROVAL_PATH), deps.store.readFile(brand, GRAPH_PATH)]);
  const approval = parseApproval(approvalFile?.content);
  const graph = parseGraph(graphFile?.content);
  const matches =
    !!approval &&
    !!graph &&
    !!graphFile &&
    (approval.graph_version === undefined || approval.graph_version === graphFile.version) &&
    (approval.graph_generated_at === undefined || approval.graph_generated_at === graph.generated_at);

  let result: BrandContext;
  if (!matches || !approval || !graph || !graphFile) {
    const reason = !approval ? "Brand is not approved" : !graph ? "Brand graph is missing" : "approval does not match the current Brand graph";
    result = { brand, task, approved: false, reason, limit, total: 0, atoms: [] };
  } else {
    const open = new Set(
      (await readConflicts(intelDeps(deps).store, brand)).filter((c) => c.status === "open").flatMap((c) => c.options.map((o) => o.rule)),
    );
    const clean = graph.atoms.filter((a) => !open.has(a.statement));
    const paths = compiledPaths(clean);
    const query = terms(task);
    const pillars = opts.pillars?.length ? new Set(opts.pillars) : null;
    const ranked = clean
      .filter((a) => !pillars || pillars.has(a.pillar))
      .map((atom) => ({ atom, score: relevance(atom, query) }))
      .filter((r) => r.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          KIND_RANK[a.atom.kind] - KIND_RANK[b.atom.kind] ||
          b.atom.confidence - a.atom.confidence ||
          a.atom.id.localeCompare(b.atom.id),
      );
    const atoms: BrandContextAtom[] = ranked.slice(0, limit).map(({ atom, score }) => ({
      id: atom.id,
      pillar: atom.pillar,
      topic: atom.topic,
      kind: atom.kind,
      statement: atom.statement,
      value: atom.value,
      path: paths.get(atom.id)!,
      sources: atom.sources.map(toSource).filter((s): s is RuleSource => !!s),
      confidence: atom.confidence,
      stability: atom.stability,
      score,
    }));
    result = {
      brand,
      task,
      approved: true,
      approval: { ...approval, graph_version: graphFile.version, graph_generated_at: graph.generated_at },
      limit,
      total: ranked.length,
      atoms,
    };
  }

  if (opts.log ?? true) {
    await deps.store.logEvent({
      brand,
      client: opts.client ?? "web",
      tool: "get_brand_context",
      args: { task, limit, ...(opts.pillars?.length ? { pillars: opts.pillars } : {}) },
      resultSummary: brandContextSummary(result),
      score: null,
    });
  }
  return result;
}

export function brandContextSummary(c: BrandContext): string {
  if (!c.approved) return `excluded: ${c.reason}`;
  return `${c.atoms.length}/${c.total} atoms, graph v${c.approval?.graph_version}${c.atoms.length ? `: ${c.atoms.map((a) => a.id).join(",")}` : ""}`;
}
