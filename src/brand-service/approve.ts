import type { BrandStore } from "@/brand-store";
import type { BrandId } from "@/domain";
import { fromPlatformStore } from "@/intel/brand-store/adapter";
import { GRAPH_PATH, readConflicts } from "@/intel/agents/onboarding";
import { CHANNELS, skillPath } from "@/intel/agents/skill-writer";
import { APPROVAL_PATH } from "./brand-context";
import type { SkillWriter } from "./skills";
import type { ApproveResult, ApprovalState, BrandApproval } from "./types";

export const BRAND_GRAPH_PATH = GRAPH_PATH;
const APPROVAL_SOURCE = "calibration:approval";

/** An approval the service refuses; `status` is the HTTP status the route returns. */
export class ApprovalError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409,
  ) {
    super(message);
    this.name = "ApprovalError";
  }
}

function parseApproval(content: string | undefined): BrandApproval | null {
  if (!content) return null;
  try {
    const parsed = JSON.parse(content) as BrandApproval;
    return parsed?.status === "approved" ? parsed : null;
  } catch {
    return null;
  }
}

function graphGeneratedAt(content: string): string | null {
  try {
    const value = (JSON.parse(content) as { generated_at?: unknown }).generated_at;
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

/** Where Calibration stands: the current Brand graph, open Conflicts and the latest approval. */
export async function approvalState(store: BrandStore, brand: BrandId): Promise<ApprovalState> {
  const [graphFile, approvalFile, conflicts] = await Promise.all([
    store.readFile(brand, BRAND_GRAPH_PATH),
    store.readFile(brand, APPROVAL_PATH),
    readConflicts(fromPlatformStore(store), brand),
  ]);
  const graph = graphFile ? { path: BRAND_GRAPH_PATH, version: graphFile.version, generated_at: graphGeneratedAt(graphFile.content) } : null;
  const approval = parseApproval(approvalFile?.content);
  return {
    brand,
    graph,
    openConflicts: conflicts.filter((c) => c.status !== "resolved").map((c) => ({ id: c.id, question: c.question, path: c.path })),
    approval: approval && approvalFile ? { ...approval, version: approvalFile.version } : null,
    approved: !!approval && !!graph && approval.graph_version === graph.version,
  };
}

/**
 * Approves the current Brand graph once every Conflict is settled, then (re)generates every
 * channel Skill. Each approval is a new immutable Version of `.system/approval.json`; approving
 * the same graph Version again reuses it and only retries the Skills.
 */
export async function approveBrand(
  deps: { store: BrandStore; skillWriter: SkillWriter },
  brand: BrandId,
  opts: { approvedBy?: string; now?: () => Date } = {},
): Promise<ApproveResult> {
  const { store, skillWriter } = deps;
  const state = await approvalState(store, brand);
  if (!state.graph) throw new ApprovalError(`No Brand graph to approve for ${brand}; finish onboarding first`, 404);
  if (state.openConflicts.length) {
    throw new ApprovalError(`Settle ${state.openConflicts.length} open Conflict(s) before approving: ${state.openConflicts.map((c) => c.id).join(", ")}`, 409);
  }

  let approval = state.approved ? state.approval! : null;
  const reused = !!approval;
  if (!approval) {
    const record: BrandApproval = {
      status: "approved",
      approved_at: (opts.now ?? (() => new Date()))().toISOString(),
      approved_by: opts.approvedBy?.trim() || "Head of Brand",
      graph_version: state.graph.version,
      ...(state.graph.generated_at ? { graph_generated_at: state.graph.generated_at } : {}),
    };
    const written = await store.writeFile({
      brand,
      path: APPROVAL_PATH,
      content: `${JSON.stringify(record, null, 2)}\n`,
      source: APPROVAL_SOURCE,
      author: record.approved_by,
    });
    approval = { ...record, version: written.version };
  }

  try {
    const written = await skillWriter.regenerate(brand, CHANNELS.map((c) => skillPath(brand, c)), {
      source: `approval:v${approval.version}`,
      author: "skill-writer",
    });
    return { approval, reused, skills: { status: "generated", paths: written.map((v) => v.path) } };
  } catch (err) {
    return { approval, reused, skills: { status: "failed", error: (err as Error).message || "Skill writer failed" } };
  }
}
