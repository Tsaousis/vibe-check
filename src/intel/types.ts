// Shared domain types. Vocabulary follows GLOSSARY.md.

export type BrandId = string; // slug, e.g. "arbio"

export type SourceKind =
  | "web"
  | "css"
  | "instagram"
  | "linkedin"
  | "tiktok"
  | "brandbook"
  | "slack"
  | "notion"
  | "canva"
  | "ref"
  | "human"
  | "studio";

/** `[src: kind:detail]`, e.g. `[src: web:arbio.com/en]` */
export interface SourceTag {
  kind: SourceKind;
  detail: string;
}

export interface Frontmatter {
  how_to_use: string;
  confidence: number; // 0..1
  updated: string; // ISO date
  [key: string]: unknown;
}

/** One immutable snapshot of a File (ADR-0001). */
export interface FileVersion {
  brand: BrandId;
  path: string; // e.g. "identity/colors.md"
  version: number; // 1-based, increasing per (brand, path)
  content: string; // full Markdown including frontmatter
  source: string; // what produced this Version, e.g. "onboarding", "proposal:<id>"
  author: string; // agent name or human
  deleted: boolean;
  ts: string; // ISO timestamp
}

export interface Asset {
  path: string; // relative to the Brand's asset root, e.g. "assets/logo.svg"
  mime: string;
  originalUrl?: string;
  fetchedAt?: string;
  sha256?: string;
}

/** What every connector emits. Connectors never interpret taste. */
export interface RawSource {
  brand: BrandId;
  kind: SourceKind;
  url: string;
  fetched_at: string;
  text: string;
  /** Structured hints a connector can extract mechanically (CSS colours, font families, ...). */
  meta?: Record<string, unknown>;
  assets: Asset[];
}

export type ProposalStatus = "pending" | "accepted" | "rejected";
export type ProposalTrigger = "slack" | "studio" | "reference" | "mcp" | "onboarding" | "human";

export interface FileChange {
  path: string;
  /** New full content; `null` deletes the File. */
  content: string | null;
}

export interface Proposal {
  id: string;
  brand: BrandId;
  trigger: ProposalTrigger;
  input: string; // the message / feedback that triggered it
  source: SourceTag;
  summary: string; // "Add 2 rules: no faces, no alcohol"
  changes: FileChange[];
  affectedSkills: string[];
  conflictingExemplary: string[];
  status: ProposalStatus;
  createdAt: string;
}

export type PoliceKind = "tiktok" | "linkedin" | "instagram" | "text" | "image" | "video";

export type PoliceContent =
  | { type: "text"; text: string }
  | { type: "images"; images: { base64: string; mime: string }[] }
  | { type: "file"; path: string }
  | { type: "url"; url: string }
  | { type: "scene"; spec: unknown };

export interface PoliceIssue {
  rule: string;
  path: string; // File the Rule lives in
  source: string; // the Rule's `[src: ...]` tag
  severity: "hard" | "soft";
  fix: string;
}

export type VerdictKind = "pass" | "needs_human" | "fail";

export interface Verdict {
  score: number; // 0..100
  verdict: VerdictKind;
  issues: PoliceIssue[];
}

/** Retrieval log row (`events` table). */
export interface RetrievalEvent {
  ts: string;
  brand: BrandId;
  client: string;
  tool: string;
  args: unknown;
  resultSummary: string;
  score?: number;
}

/** Progress events streamed by `onboard`. */
export type OnboardEvent =
  | { type: "reading"; url: string; kind: SourceKind }
  | { type: "found"; what: "swatch" | "font" | "logo" | "image" | "rule"; value: string; source: SourceTag }
  | { type: "skipped"; url: string; reason: string }
  | { type: "file"; path: string }
  | { type: "question"; id: string; question: string; options: string[]; sources: SourceTag[] }
  | { type: "done"; files: string[] };
