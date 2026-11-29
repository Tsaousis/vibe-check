import { parseGraph, type BrandGraph } from "./compiler";

/** `.system/approval.json`: a human approved one Brand graph generation for Client agents. */
export const APPROVAL_PATH = ".system/approval.json";

export interface GraphApproval {
  status: "approved";
  approved_at: string;
  approved_by: string;
  /** File Version of `.system/brand-graph.json` that was approved. */
  graph_version?: number;
  /** `generated_at` of the approved Brand graph. */
  graph_generated_at?: string;
}

export function parseApproval(content: string | undefined): GraphApproval | null {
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

export type ApprovedGraph =
  | { approved: true; approval: GraphApproval; graph: BrandGraph; graphVersion: number }
  | { approved: false; reason: string };

/** The current Brand graph, only if `.system/approval.json` approves exactly this generation. */
export function approvedGraph(approvalContent: string | undefined, graphFile: { content: string; version: number } | null): ApprovedGraph {
  const approval = parseApproval(approvalContent);
  const graph = parseGraph(graphFile?.content);
  if (!approval) return { approved: false, reason: "Brand is not approved" };
  if (!graph || !graphFile) return { approved: false, reason: "Brand graph is missing" };
  const matches =
    (approval.graph_version === undefined || approval.graph_version === graphFile.version) &&
    (approval.graph_generated_at === undefined || approval.graph_generated_at === graph.generated_at);
  if (!matches) return { approved: false, reason: "approval does not match the current Brand graph" };
  return { approved: true, approval, graph, graphVersion: graphFile.version };
}
