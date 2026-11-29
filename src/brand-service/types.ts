import type {
  AssetMeta,
  BrandId,
  FileVersion,
  PoliceContent,
  PoliceKind,
  PoliceResult,
  Proposal,
  ProposalTrigger,
  RuleSource,
  SourceSyncRun,
  SourceSyncStatus,
} from "@/domain";

export interface OnboardOptions {
  /** "Research me" (website + public socials + Tavily). */
  research?: boolean;
  /** Public channels explicitly selected during Ingestion. */
  researchChannels?: {
    website?: boolean;
    instagram?: boolean;
    tiktok?: boolean;
    linkedin?: boolean;
    youtube?: boolean;
    press?: boolean;
  };
  /** Connector ids to run ("Connect my sources"). */
  connectors?: string[];
  /** Extra connector targets (brand-book URL or PDF path, `slack` channels, `slackExclude`...). */
  targets?: Record<string, string>;
}

/** Outcome of one Slack sync run (see SourceSyncRun): counts, channels, skips, failures, Change reviews, checkpoint. */
export type SlackSyncSummary = SourceSyncRun;

export interface ConflictQuestion {
  id: string;
  /** e.g. "Instagram shows guests' faces, but Slack says no faces. Which is intentional?" */
  question: string;
  options: { id: string; label: string; source: RuleSource }[];
  affectedPaths: string[];
}

/** Streamed by onboard() and rendered as the live log. */
export type OnboardEvent =
  | { type: "log"; message: string; source?: string }
  | { type: "asset"; asset: AssetMeta }
  | { type: "file"; path: string; version: number }
  | { type: "conflict"; question: ConflictQuestion }
  | { type: "error"; message: string; source?: string }
  | { type: "done"; brand: BrandId; files: string[] };

export interface ConflictAnswer {
  questionId: string;
  optionId?: string;
  /** Free-text answer instead of an option. */
  text?: string;
}

/** What `propose` turns into a Proposal (via the Curator). */
export interface ProposeInput {
  /** The message, feedback or reference that triggered it. */
  text: string;
  source: RuleSource;
  /** Optional context: Slack thread, Studio output id, etc. */
  context?: Record<string, unknown>;
  author?: string;
}

export interface AcceptResult {
  proposal: Proposal;
  written: FileVersion[];
  regeneratedSkills: string[];
}

export interface ApprovalState {
  brand: BrandId;
  /** The current Brand graph generation: Version of `.system/brand-graph.json` and its `generated_at`. */
  graph: { path: string; version: number; generated_at: string | null } | null;
  openConflicts: { id: string; question: string; path: string }[];
  /** Latest approval, with the Version of `.system/approval.json` that holds it. */
  approval: (BrandApproval & { version: number }) | null;
  /** The latest approval covers the current Brand graph Version. */
  approved: boolean;
}

export type SkillGeneration = { status: "generated"; paths: string[] } | { status: "failed"; error: string };

export interface ApproveResult {
  approval: BrandApproval & { version: number };
  /** The current graph Version was already approved; no new approval Version was written. */
  reused: boolean;
  skills: SkillGeneration;
}

export interface ScoutedReference {
  name: string;
  url: string;
  why: string;
  borrow: string[];
  avoid: string[];
}

/** Brand-book Sources to import: a guidelines site, a PDF (path, URL or uploaded bytes), or both. */
export interface BrandbookImportInput {
  url?: string;
  pdf?: string | { name: string; data: Uint8Array };
  /** Max pages to crawl on the site (default 15). */
  maxPages?: number;
}

/** `.system/approval.json`: a human approved this Brand graph generation for Client agents. */
export interface BrandApproval {
  status: "approved";
  approved_at: string;
  approved_by: string;
  /** File Version of `.system/brand-graph.json` that was approved. */
  graph_version?: number;
  /** `generated_at` of the approved Brand graph. */
  graph_generated_at?: string;
}

/** One grounded atom from the approved Brand graph, with its Sources and where it lives in the Brand home. */
export interface BrandContextAtom {
  id: string;
  pillar: "dna" | "strategy" | "identity" | "expression" | "activation";
  topic: string;
  kind: "fact" | "rule" | "example" | "relationship";
  statement: string;
  value?: string;
  path: string;
  sources: RuleSource[];
  confidence: number;
  stability: "slow" | "medium" | "fast";
  score: number;
}

export interface BrandContext {
  brand: BrandId;
  task: string;
  approved: boolean;
  /** Why nothing was returned when `approved` is false. */
  reason?: string;
  approval?: BrandApproval;
  limit: number;
  /** Relevant atoms before the limit. */
  total: number;
  atoms: BrandContextAtom[];
}

/**
 * brand-service: the second seam. The UI, Slack bot, MCP tools and onboarding call this for
 * workflows and mutations, never the agents directly; plain reads may use brand-store.
 */
export interface BrandService {
  onboard(brand: BrandId, url: string, options?: OnboardOptions): AsyncIterable<OnboardEvent>;
  /** Imports an existing brand book into high-Confidence Files tagged `[src: brandbook:<page>]`. */
  importBrandbook(brand: BrandId, input: BrandbookImportInput): AsyncIterable<OnboardEvent>;
  answerConflict(brand: BrandId, answer: ConflictAnswer): Promise<FileVersion[]>;
  /** Runs the Curator; resolves to null when the input states no taste (small talk). */
  propose(brand: BrandId, trigger: ProposalTrigger, input: ProposeInput): Promise<Proposal | null>;
  /** Records a sourced Proposal from a Studio "Keep this" or "Never this" decision. */
  studioFeedback(brand: BrandId, input: import("./studio-feedback").StudioFeedbackInput): Promise<Proposal>;
  accept(brand: BrandId, proposalId: string, opts?: { edits?: Partial<Pick<Proposal, "changes" | "rules" | "summary">> & { replaces?: Record<string, string> }; decidedBy?: string }): Promise<AcceptResult>;
  reject(brand: BrandId, proposalId: string, opts?: { decidedBy?: string; reason?: string }): Promise<Proposal>;
  police(brand: BrandId, kind: PoliceKind, content: PoliceContent, opts?: { client?: string; log?: boolean }): Promise<PoliceResult>;
  scoutReferences(brand: BrandId, opts?: { category?: string; k?: number }): Promise<ScoutedReference[]>;
  /** Backfills, then incrementally syncs, Slack into unreviewed raw Source records (read-only on Slack). */
  syncSlack(brand: BrandId, opts?: { scope?: import("@/connectors/slack").SlackScope; propose?: boolean }): Promise<SlackSyncSummary>;
  /** Sync health: last run, last successful sync, checkpoint, actionable error and next retry. */
  slackSyncStatus(brand: BrandId): Promise<SourceSyncStatus>;
  /** Polls Notion and opens Change Reviews for new or changed pages without mutating approved Rules. */
  syncNotion(brand: BrandId, targets: string | string[], options?: import("@/connectors/notion").NotionOptions): Promise<SourceSyncRun>;
  /** Polls one Figma file and opens Change Reviews for changed design-system material. */
  syncFigma(brand: BrandId, target: string, options?: import("@/connectors/figma").FigmaOptions): Promise<SourceSyncRun>;
  /** Polls Canva and opens Change Reviews for changed designs, templates, or uploaded images. */
  syncCanva(brand: BrandId, options?: import("@/connectors/canva").CanvaOptions): Promise<SourceSyncRun>;
  /** Sync health for a continuously polled connected Source. */
  sourceSyncStatus(
    brand: BrandId,
    kind: "notion" | "figma" | "canva",
  ): Promise<SourceSyncStatus>;
  /** Lists customer-authored, imported, and generated Skills by workflow. */
  listSkills(brand: BrandId): Promise<import("./workflow-skills").WorkflowSkill[]>;
  /** Appends a new Version of a customer-authored or GitHub-imported workflow Skill. */
  saveSkill(
    brand: BrandId,
    input: import("./workflow-skills").SaveWorkflowSkillInput,
  ): Promise<{ skill: import("./workflow-skills").WorkflowSkill; version: FileVersion }>;
  /** Resolves a workflow Skill, including legacy generated channel Skills. */
  getSkill(brand: BrandId, workflow: string): Promise<import("@/domain").BrandFile | null>;
  /** Approves the Brand graph (blocked while Conflicts are open) and regenerates every Skill. */
  approve(brand: BrandId, opts?: { approvedBy?: string }): Promise<ApproveResult>;
  /** Task-relevant Rules and facts from the approved Brand graph only; logged to the Retrieval log. */
  brandContext(brand: BrandId, task: string, opts?: { limit?: number; pillars?: BrandContextAtom["pillar"][]; client?: string; log?: boolean }): Promise<BrandContext>;
}
