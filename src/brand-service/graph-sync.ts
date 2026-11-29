import type { BrandStore } from "@/brand-store";
import type { BrandId, FileVersion, Proposal } from "@/domain";
import { APPROVAL_PATH, applyAcceptedRules, approvedGraph, GRAPH_PATH, parseGraph, type GraphApproval } from "@/intel/agents/onboarding";

/**
 * Keeps the Brand graph in step with an accepted Proposal so Brand context and Skills never serve a
 * Rule the human replaced. Accepting is a human decision on exactly these Rules, so an approved graph
 * stays approved at its new Version; an unapproved graph still needs Calibration approval.
 */
export async function syncAcceptedProposal(
  store: BrandStore,
  brand: BrandId,
  proposal: Proposal,
  replaces: Record<string, string>,
  opts: { author: string; now?: () => Date },
): Promise<FileVersion[]> {
  const [graphFile, approvalFile] = await Promise.all([store.readFile(brand, GRAPH_PATH), store.readFile(brand, APPROVAL_PATH)]);
  const graph = parseGraph(graphFile?.content);
  if (!graph) return [];
  const rules = proposal.rules.map((r) => ({
    text: r.text,
    path: r.path,
    sources: r.sources.map((s) => `${s.kind}:${s.detail}`),
    replaces: replaces[r.text],
  }));
  const now = (opts.now ?? (() => new Date()))().toISOString();
  const next = applyAcceptedRules(graph, rules, now);
  if (!next) return [];
  const source = `proposal:${proposal.id}`;
  const written = await store.writeFile({ brand, path: GRAPH_PATH, content: `${JSON.stringify(next, null, 2)}\n`, source, author: opts.author });
  if (!approvedGraph(approvalFile?.content, graphFile).approved) return [written];
  const approval: GraphApproval = {
    status: "approved",
    approved_at: now,
    approved_by: opts.author,
    graph_version: written.version,
    graph_generated_at: next.generated_at,
  };
  const approved = await store.writeFile({ brand, path: APPROVAL_PATH, content: `${JSON.stringify(approval, null, 2)}\n`, source, author: opts.author });
  return [written, approved];
}
