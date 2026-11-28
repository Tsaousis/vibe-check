import { randomUUID } from "node:crypto";
import type { Proposal } from "@/domain";
import { getLlm, getResearch, type Llm, type Research } from "@/ai";
import { getBrandStore, type BrandStore } from "@/brand-store";
import { onboardFigma } from "./figma";
import type { BrandService } from "./types";

export type * from "./types";

export interface BrandServiceDeps {
  store: BrandStore;
  llm: Llm;
  research: Research;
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
  const { store } = deps;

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

    async answerConflict() {
      throw new NotImplementedError("answerConflict", "onboarding agent ticket");
    },

    async propose() {
      throw new NotImplementedError("propose", "Curator ticket");
    },

    /** Applies a pending Proposal: writes one Version per change and records the decision. */
    async accept(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      const proposal: Proposal = { ...pending, ...opts.edits };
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
      // TODO(Skill writer ticket): regenerate proposal.affectedSkills here.
      const regeneratedSkills: string[] = [];
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "accepted",
        payload: { decidedBy: opts.decidedBy ?? "human", proposal: opts.edits ?? {}, regeneratedSkills },
      });
      return { proposal: { ...proposal, status: "accepted" }, written, regeneratedSkills };
    },

    async reject(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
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
