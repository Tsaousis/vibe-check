import type {
  AssetMeta,
  BrandFile,
  BrandId,
  FileEntry,
  FilePath,
  FileVersion,
  GrepMatch,
  Proposal,
  ProposalEvent,
  RetrievalEvent,
  SearchHit,
  SourceRecord,
  SourceSyncRun,
  WriteFileInput,
} from "@/domain";

/**
 * brand-store: the core seam. Everything that persists a Brand home goes through here.
 * Implementations hide storage completely (ClickHouse per ADR-0001, Assets on local disk).
 */
export interface BrandStore {
  /** Brands that have at least one File Version. */
  listBrands(): Promise<BrandId[]>;

  /** Whether the Brand has at least one current File (cheaper than listBrands for one Brand). */
  hasBrand(brand: BrandId): Promise<boolean>;

  /** Current (non-deleted) Files, sorted by path. `prefix` filters by directory, e.g. "identity/". */
  listFiles(brand: BrandId, opts?: { prefix?: string }): Promise<FileEntry[]>;

  /** Latest Version (or the given one). Returns null if missing or (for latest) deleted. */
  readFile(brand: BrandId, path: FilePath, version?: number): Promise<BrandFile | null>;

  /** Appends a new Version; never mutates older ones. */
  writeFile(input: WriteFileInput): Promise<FileVersion>;

  /** Appends a deletion Version. */
  deleteFile(brand: BrandId, path: FilePath, meta: { source: string; author: string }): Promise<FileVersion>;

  /** Every Version of a File, newest first (including deletions). */
  fileHistory(brand: BrandId, path: FilePath): Promise<FileVersion[]>;

  /** Regex (or plain substring) search over current Files, line by line. */
  grep(brand: BrandId, pattern: string, opts?: { ignoreCase?: boolean; prefix?: string; limit?: number }): Promise<GrepMatch[]>;

  /** Ranked keyword search over current Files. */
  search(brand: BrandId, query: string, opts?: { limit?: number }): Promise<SearchHit[]>;

  writeAsset(brand: BrandId, path: string, data: Uint8Array, meta?: Omit<AssetMeta, "path">): Promise<AssetMeta>;
  readAsset(brand: BrandId, path: string): Promise<{ data: Buffer; meta: AssetMeta } | null>;
  listAssets(brand: BrandId): Promise<AssetMeta[]>;

  /** Proposals are event-sourced: append a status transition. */
  appendProposalEvent(event: Omit<ProposalEvent, "ts"> & { ts?: string }): Promise<void>;
  /** Proposals with their current status (latest event wins), newest first. */
  listProposals(brand: BrandId, opts?: { status?: Proposal["status"] }): Promise<Proposal[]>;
  getProposal(brand: BrandId, id: string): Promise<Proposal | null>;

  /** Retrieval log. */
  logEvent(event: Omit<RetrievalEvent, "ts"> & { ts?: string }): Promise<void>;
  /** Appends several Retrieval log events in one insert. */
  logEvents(events: (Omit<RetrievalEvent, "ts"> & { ts?: string })[]): Promise<void>;
  listEvents(brand: BrandId, opts?: { limit?: number; tool?: string }): Promise<RetrievalEvent[]>;

  /** Raw Source records (Slack messages...), stored as read and always unreviewed. */
  appendSourceRecords(records: SourceRecord[]): Promise<void>;
  /** Latest read of each record of a kind, oldest said first. */
  listSourceRecords(brand: BrandId, kind: SourceRecord["kind"], opts?: { limit?: number; ids?: string[] }): Promise<SourceRecord[]>;
  /** Incremental sync position of a connector for a Brand (latest saved wins). */
  saveSourceCursor(brand: BrandId, kind: SourceRecord["kind"], cursor: Record<string, unknown>): Promise<void>;
  readSourceCursor(brand: BrandId, kind: SourceRecord["kind"]): Promise<Record<string, unknown> | null>;
  /** Sync run history of a connector (observability), newest first. */
  appendSourceSyncRun(run: SourceSyncRun): Promise<void>;
  listSourceSyncRuns(brand: BrandId, kind: SourceRecord["kind"], opts?: { limit?: number; status?: SourceSyncRun["status"][] }): Promise<SourceSyncRun[]>;

  close(): Promise<void>;
}
