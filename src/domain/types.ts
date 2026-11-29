/**
 * Shared domain types. Vocabulary follows GLOSSARY.md; shapes follow docs/spec.md.
 * Keep this file stable: every module (MCP tools, connectors, agents, UI) imports from here.
 */

/** Slug identifying a Brand, e.g. "arbio". */
export type BrandId = string;

/** Path of a File inside a Brand home, e.g. "identity/colors.md". No leading slash. */
export type FilePath = string;

/** Frontmatter every File starts with. */
export interface FileFrontmatter {
  how_to_use?: string;
  confidence?: Confidence;
  updated?: string;
  [key: string]: unknown;
}

export type Confidence = "high" | "medium" | "low";

/** One immutable Version of a File. */
export interface FileVersion {
  brand: BrandId;
  path: FilePath;
  /** 1-based, increases by one per write to (brand, path). */
  version: number;
  /** Full Markdown content including frontmatter. */
  content: string;
  frontmatter: FileFrontmatter;
  /** Free-form Source of this Version (e.g. "seed", "proposal:<id>", "onboarding"). */
  source: string;
  /** Who wrote it (human name, agent name). */
  author: string;
  deleted: boolean;
  /** ISO timestamp. */
  ts: string;
}

/** A File as it currently is: its latest non-deleted Version. */
export type BrandFile = FileVersion;

/** Listing entry for ls / the Context tree. */
export interface FileEntry {
  path: FilePath;
  version: number;
  ts: string;
  size: number;
}

/** Input for writing a new Version. */
export interface WriteFileInput {
  brand: BrandId;
  path: FilePath;
  content: string;
  source: string;
  author: string;
  /** Write a deletion Version. Content is ignored. */
  deleted?: boolean;
}

export interface GrepMatch {
  path: FilePath;
  line: number;
  text: string;
}

export interface SearchHit {
  path: FilePath;
  score: number;
  snippet: string;
}

// ---------- Rules and Sources ----------

/** Kinds allowed in a Rule's source tag `[src: kind:detail]`. */
export const SOURCE_KINDS = [
  "web",
  "css",
  "instagram",
  "linkedin",
  "tiktok",
  "brandbook",
  "slack",
  "ref",
  "human",
  "studio",
  "figma",
  "canva",
  "notion",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface RuleSource {
  kind: SourceKind;
  /** Whatever follows `kind:` (a URL, a Slack permalink, a person's name...). */
  detail: string;
}

/** A single sourced statement parsed from a File. */
export interface Rule {
  /** The statement without its source tags. */
  text: string;
  sources: RuleSource[];
  path?: FilePath;
  line?: number;
}

// ---------- Assets ----------

export interface AssetMeta {
  /** Path under the Brand's asset folder, e.g. "logo/arbio.svg". */
  path: string;
  originalUrl?: string;
  fetchedAt?: string;
  sha256?: string;
  contentType?: string;
}

// ---------- Taste changes ----------

export type ProposalTrigger = "slack" | "source_sync" | "studio" | "reference" | "client_agent" | "onboarding" | "human";

export type ProposalStatus = "pending" | "accepted" | "rejected";

export interface FileChange {
  path: FilePath;
  /** Full new content of the File (the Curator writes whole Files). */
  content: string;
  /** Version the change was based on, to surface staleness. */
  baseVersion?: number;
}

export interface Proposal {
  id: string;
  brand: BrandId;
  trigger: ProposalTrigger;
  /** Human-readable summary, e.g. "Add 2 rules: no faces, no alcohol". */
  summary: string;
  /** Rules being added or changed. */
  rules: Rule[];
  changes: FileChange[];
  /** Skills that must be regenerated if accepted, e.g. ["skills/arbio-tiktok/SKILL.md"]. */
  affectedSkills: FilePath[];
  /** Exemplary work that breaks the new Rules. */
  conflictingExemplary: FilePath[];
  source: RuleSource;
  /** Where it came from, e.g. { slack: { channel, ts, threadTs, user } } so replies stay in sync. */
  context?: Record<string, unknown>;
  status: ProposalStatus;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

/** One row of `proposal_events`: proposals are event-sourced status transitions. */
export interface ProposalEvent {
  proposalId: string;
  brand: BrandId;
  status: ProposalStatus;
  /** JSON payload: full Proposal on "pending", edits/decider on decisions. */
  payload: Record<string, unknown>;
  ts: string;
}

// ---------- brand-police ----------

export type PoliceKind = "tiktok" | "linkedin" | "instagram" | "text" | "image" | "video";

export type PoliceContent =
  | { type: "text"; text: string }
  | { type: "image_base64"; data: string; mimeType: string }
  | { type: "file"; path: string }
  | { type: "url"; url: string }
  | { type: "scene_spec"; spec: Record<string, unknown> };

export type Verdict = "pass" | "needs_human" | "fail";

export interface PoliceIssue {
  rule: string;
  path: FilePath;
  source: string;
  severity: "hard" | "soft";
  fix: string;
}

export interface PoliceResult {
  score: number;
  verdict: Verdict;
  issues: PoliceIssue[];
}

/** Score bands from the spec: any hard issue fails; else >=80 pass, 60-79 needs human, <60 fail. */
export function verdictFor(score: number, issues: PoliceIssue[]): Verdict {
  if (issues.some((i) => i.severity === "hard")) return "fail";
  if (score >= 80) return "pass";
  if (score >= 60) return "needs_human";
  return "fail";
}

// ---------- Retrieval log ----------

export interface RetrievalEvent {
  ts: string;
  brand: BrandId;
  /** Client agent identifier (MCP clientInfo name, "web", "slack"...). */
  client: string;
  /** Tool or operation, e.g. "cat", "brand_police". */
  tool: string;
  args: Record<string, unknown>;
  resultSummary: string;
  /** brand-police score, when the event is a check. */
  score?: number | null;
}

/** Alias used in the spec. */
export type Event = RetrievalEvent;

// ---------- Connectors ----------

export type RawSourceKind =
  | "website"
  | "instagram"
  | "linkedin"
  | "tiktok"
  | "tavily"
  | "brandbook"
  | "pdf"
  | "slack"
  | "figma"
  | "canva"
  | "notion";

export interface RawAsset {
  url: string;
  contentType?: string;
  /** Local path once downloaded via brand-store writeAsset. */
  localPath?: string;
  alt?: string;
}

/** What every connector produces. Connectors never interpret taste. */
export interface RawSource {
  brand: BrandId;
  kind: RawSourceKind;
  url: string;
  fetched_at: string;
  text: string;
  assets: RawAsset[];
}

/** A file shared alongside a sourced record; `text` is set when its content could be read. */
export interface SourceRecordFile {
  id: string;
  name: string;
  mimetype?: string;
  permalink?: string;
  text?: string;
}

/**
 * One raw item read from a connected Source (a Slack message or thread reply), stored as read.
 * Records are never Rules: they stay "unreviewed" and only feed onboarding and the Curator.
 */
/** Why a Source sync (or one item of it) failed, and what to do about it. */
export interface SourceSyncError {
  /** Provider error code, e.g. "missing_scope", "ratelimited", "not_connected". */
  code: string;
  message: string;
  /** Retrying later may succeed without anyone changing anything. */
  retryable: boolean;
  /** Earliest sensible retry (retryable errors only). */
  retryAt?: string;
  /** What a human should do to fix it. */
  action: string;
}

/** One run of a Source connector sync, appended to `source_sync_runs`. */
export interface SourceSyncRun {
  id: string;
  brand: BrandId;
  kind: RawSourceKind;
  /** ok: everything in scope was read; partial: some channels/files failed; failed: nothing was read. */
  status: "ok" | "partial" | "failed";
  startedAt: string;
  finishedAt: string;
  counts: { new: number; changed: number; unchanged: number; skipped: number; failed: number };
  /** Containers read (Slack channels); backfilled = first read. */
  channels: { id: string; name: string; backfilled: boolean }[];
  skipped: { channel: string; reason: string }[];
  failed: { item: string; channel?: string; error: SourceSyncError }[];
  /** Proposal ids opened for Change review from this run's new activity. */
  changeReviews: string[];
  /** Continuation checkpoint saved by this run (the previous one is kept when the run failed). */
  cursor: Record<string, unknown> | null;
  error?: SourceSyncError;
}

/** Current sync health of a Source for a Brand. */
export interface SourceSyncStatus {
  brand: BrandId;
  kind: RawSourceKind;
  state: SourceSyncRun["status"] | "never";
  lastRun?: SourceSyncRun;
  lastSuccessAt?: string;
  cursor: Record<string, unknown> | null;
  nextRetryAt?: string;
}

export interface SourceRecord {
  brand: BrandId;
  kind: RawSourceKind;
  /** Stable id within the kind, e.g. "C0123:1732800000.000100". */
  id: string;
  /** Channel (or folder, page...) the record lives in. */
  containerId: string;
  containerName: string;
  /** Id of the thread parent when the record is a reply or a parent; "" otherwise. */
  threadId: string;
  authorId: string;
  authorName: string;
  /** ISO timestamp of when it was said. */
  postedAt: string;
  permalink: string;
  text: string;
  files: SourceRecordFile[];
  status: "unreviewed";
  /** ISO timestamp of when Vibe Check read it. */
  fetchedAt: string;
}
