import { randomUUID } from "node:crypto";
import type { FileVersion, Proposal } from "@/domain";
import { getLlm, getResearch, type Llm, type Research } from "@/ai";
import { getBrandStore, type BrandStore } from "@/brand-store";
import { applyRuleEditsToChanges, proposeChange } from "./propose";
import type { BrandService } from "./types";

export type * from "./types";

export interface BrandServiceDeps {
  store: BrandStore;
  llm: Llm;
  research: Research;
  /**
   * Optional hook invoked immediately after a Proposal's File Versions are written.
   * Returns the paths of regenerated Skills (wired by the Skill writer ticket, VIB-17).
   */
  onAccept?: (proposal: Proposal, written: FileVersion[]) => Promise<string[]>;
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
  const { store, onAccept } = deps;

  return {
    // eslint-disable-next-line require-yield
    async *onboard() {
      throw new NotImplementedError("onboard", "onboarding agent ticket");
    },

    async answerConflict() {
      throw new NotImplementedError("answerConflict", "onboarding agent ticket");
    },

    async propose(brand, trigger, input) {
      return proposeChange(store, brand, trigger, input);
    },

    /** Applies a pending Proposal: writes one Version per change and records the decision. */
    async accept(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);

      const edits = opts.edits ? { ...opts.edits } : undefined;
      if (edits?.rules && !edits.changes) {
        edits.changes = applyRuleEditsToChanges(pending, edits.rules);
      }

      const proposal: Proposal = { ...pending, ...edits };
      const decidedBy = opts.decidedBy ?? "human";
      const written: FileVersion[] = [];
      for (const change of proposal.changes) {
        written.push(
          await store.writeFile({
            brand,
            path: change.path,
            content: change.content,
            source: `proposal:${proposalId}`,
            author: decidedBy,
          }),
        );
      }

      // Hook for Skill writer (VIB-17): regenerate proposal.affectedSkills after Versions land.
      const regeneratedSkills = onAccept ? await onAccept(proposal, written) : [];
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "accepted",
        payload: { decidedBy, proposal: edits ?? {}, regeneratedSkills },
      });
      return {
        proposal: { ...proposal, status: "accepted", decidedBy, decidedAt: new Date().toISOString() },
        written,
        regeneratedSkills,
      };
    },

    async reject(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      const decidedBy = opts.decidedBy ?? "human";
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "rejected",
        payload: { decidedBy, reason: opts.reason ?? "" },
      });
      return { ...pending, status: "rejected", decidedBy, decidedAt: new Date().toISOString() };
    },

    async police() {
      throw new NotImplementedError("police", "brand-police ticket");
    },

    async scoutReferences() {
      throw new NotImplementedError("scoutReferences", "Reference scout ticket");
    },
  };
}

/** Records a new pending Proposal (used by the Curator and tests). */
export async function recordProposal(
  store: BrandStore,
  input: Omit<Proposal, "id" | "status" | "createdAt"> & { id?: string },
): Promise<Proposal> {
  const id = input.id ?? randomUUID();
  const { id: _ignored, ...rest } = input;
  await store.appendProposalEvent({ proposalId: id, brand: input.brand, status: "pending", payload: { ...rest } });
  return (await store.getProposal(input.brand, id))!;
}

const globalForService = globalThis as unknown as { __vibeBrandService?: BrandService };

export function getBrandService(): BrandService {
  return (globalForService.__vibeBrandService ??= createBrandService({
    store: getBrandStore(),
    llm: getLlm(),
    research: getResearch(),
  }));
}
