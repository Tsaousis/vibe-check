import type { BrandId } from "@/domain";
import { scoutReferences as scout } from "@/intel/agents/reference-scout";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";
import { recordProposal } from "./record";
import type { ScoutedReference } from "./types";

/** Reference scout: Tavily-backed suggestions, each recorded as a pending Proposal for Change reviews. */
export async function scoutReferences(deps: BrandServiceDeps, brand: BrandId, opts: { category?: string; k?: number } = {}): Promise<ScoutedReference[]> {
  const result = await scout({ ...intelDeps(deps), brand, k: opts.k });
  const out: ScoutedReference[] = [];
  for (const s of result.suggestions) {
    const p = s.proposal;
    await recordProposal(deps.store, {
      brand,
      trigger: "reference",
      summary: p.summary,
      rules: [],
      changes: p.changes.flatMap((c) => (c.content === null ? [] : [{ path: c.path, content: c.content }])),
      affectedSkills: p.affectedSkills,
      conflictingExemplary: p.conflictingExemplary,
      source: p.source,
      context: { scout: { why: s.why, evidence: s.evidence, category: result.category } },
    });
    out.push({ name: s.reference.name, url: s.reference.link ?? s.evidence[0]?.url ?? "", why: s.why, borrow: s.reference.borrow, avoid: s.reference.avoid });
  }
  return out;
}
