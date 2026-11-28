import { randomUUID } from "node:crypto";
import type { BrandStore } from "@/brand-store";
import type { Proposal } from "@/domain";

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
