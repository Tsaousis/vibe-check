import type { BrandStore } from "@/brand-store";
import type { BrandId, FileVersion, Proposal } from "@/domain";
import { applyAcceptedRules, GRAPH_PATH, parseGraph } from "@/intel/agents/onboarding";

/**
 * Keeps the Brand graph in step with an accepted Proposal so Brand context never serves a Rule
 * the human replaced. The new graph Version needs a new approval before Client agents see it.
 */
export async function syncAcceptedProposal(
  store: BrandStore,
  brand: BrandId,
  proposal: Proposal,
  replaces: Record<string, string>,
  opts: { author: string; now?: () => Date },
): Promise<FileVersion | null> {
  const graph = parseGraph((await store.readFile(brand, GRAPH_PATH))?.content);
  if (!graph) return null;
  const rules = proposal.rules.map((r) => ({
    text: r.text,
    path: r.path,
    sources: r.sources.map((s) => `${s.kind}:${s.detail}`),
    replaces: replaces[r.text],
  }));
  const next = applyAcceptedRules(graph, rules, (opts.now ?? (() => new Date()))().toISOString());
  if (!next) return null;
  return store.writeFile({ brand, path: GRAPH_PATH, content: `${JSON.stringify(next, null, 2)}\n`, source: `proposal:${proposal.id}`, author: opts.author });
}
