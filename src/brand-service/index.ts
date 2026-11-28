import type { FileChange, Proposal } from "@/domain";
import { getLlm, getResearch, type Llm, type Research } from "@/ai";
import { getBrandStore, type BrandStore } from "@/brand-store";
import { onboardFigma } from "./figma";
import { buildChanges, propose } from "./propose";
import { createRuleSectionSkillWriter, type SkillWriter } from "./skills";
import { createStudioFeedbackProposal } from "./studio-feedback";
import { importBrandbook } from "./import-brandbook";
import type { BrandService } from "./types";

export type * from "./types";
export type { SkillWriter } from "./skills";
export type { StudioFeedbackInput } from "./studio-feedback";
export { createStudioFeedbackProposal } from "./studio-feedback";
export { recordProposal } from "./record";
export { getClientsDashboard, CLIENTS_EVENT_LIMIT } from "./clients-dashboard";
export { seedClientsDemo, RetrievalLogNotEmptyError } from "./seed-clients-demo";

export interface BrandServiceDeps {
  store: BrandStore;
  llm: Llm;
  research: Research;
  /** Regenerates Skills on accept; defaults to the minimal rule-section writer. */
  skillWriter?: SkillWriter;
}

export class NotImplementedError extends Error {
  constructor(op: string, ticket: string) {
    super(`brand-service.${op} is not implemented yet (${ticket})`);
    this.name = "NotImplementedError";
  }
}

/**
 * Wires the brand-service operations. Each operation lives in its own file under
 * src/brand-service/ once implemented (onboard.ts, propose.ts, police.ts, ...);
 * replace the stub here with an import so parallel work doesn't conflict.
 */
export function createBrandService(deps: BrandServiceDeps): BrandService {
  const { store, llm } = deps;
  const skillWriter = deps.skillWriter ?? createRuleSectionSkillWriter(store);

  return {
    async *onboard(brand, url, options = {}) {
      // Figma-only onboarding ("Connect my sources" with just the Figma toggle) runs the real connector.
      // TODO(onboarding agent ticket): run Figma via onboardFigma() alongside the other sources.
      const connectors = options.connectors ?? [];
      if (!options.research && connectors.length === 1 && connectors[0] === "figma") {
        yield* onboardFigma({ store }, brand, options.targets?.figma ?? url);
        return;
      }
      throw new NotImplementedError("onboard", "onboarding agent ticket");
    },

    importBrandbook(brand, input) {
      return importBrandbook({ store, llm }, brand, input);
    },

    async answerConflict() {
      throw new NotImplementedError("answerConflict", "onboarding agent ticket");
    },

    propose: (brand, trigger, input) => propose(deps, brand, trigger, input),

    studioFeedback: (brand, input) => createStudioFeedbackProposal(store, brand, input),

    /**
     * Applies a pending Proposal: writes one Version per change, regenerates the affected
     * Skills and records the decision. Edited rules without changes get their changes rebuilt.
     */
    async accept(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      const rebuilt = opts.edits?.rules && !opts.edits.changes
        ? { ...opts.edits, changes: await buildChanges(store, brand, opts.edits.rules.map((r) => ({ ...r, path: r.path ?? pending.changes[0]?.path }))) }
        : opts.edits;
      const edits = rebuilt?.changes ? { ...rebuilt, changes: onlyProposedFiles(pending, rebuilt.changes) } : rebuilt;
      const proposal: Proposal = { ...pending, ...edits };
      const written = [];
      for (const change of proposal.changes) {
        written.push(
          await store.writeFile({
            brand,
            path: change.path,
            content: change.content,
            source: `proposal:${proposalId}`,
            author: opts.decidedBy ?? "human",
          }),
        );
      }
      const skillVersions = await skillWriter.regenerate(brand, proposal.affectedSkills, {
        proposal,
        author: "skill-writer",
      });
      written.push(...skillVersions);
      const regeneratedSkills = skillVersions.map((v) => v.path);
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "accepted",
        payload: { decidedBy: opts.decidedBy ?? "human", proposal: edits ?? {}, edited: Boolean(edits), regeneratedSkills },
      });
      return { proposal: { ...proposal, status: "accepted" }, written, regeneratedSkills };
    },

    async reject(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "rejected",
        payload: { decidedBy: opts.decidedBy ?? "human", reason: opts.reason ?? "" },
      });
      return { ...pending, status: "rejected" };
    },

    async police() {
      throw new NotImplementedError("police", "brand-police ticket");
    },

    async scoutReferences() {
      throw new NotImplementedError("scoutReferences", "Reference scout ticket");
    },
  };
}

/** Edits may change the content of the Files a Proposal touches, never add other Files. */
function onlyProposedFiles(pending: Proposal, changes: FileChange[]): FileChange[] {
  const proposed = new Map(pending.changes.map((c) => [c.path, c]));
  return changes.map((c) => {
    const original = proposed.get(c.path);
    if (!original) throw new Error(`Invalid edit: ${c.path} is not part of Proposal ${pending.id}`);
    return { ...c, baseVersion: original.baseVersion };
  });
}

const globalForService = globalThis as unknown as { __vibeBrandService?: BrandService };

export function getBrandService(): BrandService {
  return (globalForService.__vibeBrandService ??= createBrandService({
    store: getBrandStore(),
    llm: getLlm(),
    research: getResearch(),
  }));
}
