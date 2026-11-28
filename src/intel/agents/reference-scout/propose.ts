import { randomUUID } from "node:crypto";
import type { BrandStore } from "@/intel/brand-store";
import type { BrandId, Proposal, ProposalTrigger, SourceTag } from "@/intel/types";
import { referencePath, serializeReference, validateReference, type Reference } from "./reference";

export interface ProposeReferenceInput {
  brand: BrandId;
  reference: Reference;
  /** Who or what asked for it: a human in the References view, or the scout's evidence. */
  source: SourceTag;
  /** The triggering message, e.g. "Add Aesop as a palette reference" or the scout's reason. */
  input: string;
  trigger?: ProposalTrigger;
  now?: Date;
  id?: string;
}

/**
 * Turns a new or changed Reference into a pending Proposal. Writes nothing: a human's Yes in Change
 * reviews applies `changes` as a new Version (append-only, ADR-0001).
 */
export async function proposeReference(store: BrandStore, p: ProposeReferenceInput): Promise<Proposal> {
  const ref = validateReference(p.reference);
  const now = p.now ?? new Date();
  const path = referencePath(ref.name);
  const existing = await store.readFile(p.brand, path);
  const verb = existing && !existing.deleted ? "Update" : "Add";
  return {
    id: p.id ?? randomUUID(),
    brand: p.brand,
    trigger: p.trigger ?? "reference",
    input: p.input,
    source: p.source,
    summary: `${verb} Reference: ${ref.name} (${ref.kind}, weight ${ref.weight}, ${ref.scope.join(", ")})`,
    changes: [{ path, content: serializeReference(ref, now) }],
    affectedSkills: [],
    conflictingExemplary: [],
    status: "pending",
    createdAt: now.toISOString(),
  };
}
