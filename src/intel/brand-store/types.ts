import type { Asset, BrandId, FileVersion, RetrievalEvent } from "@/intel/types";

export interface WriteFileInput {
  brand: BrandId;
  path: string;
  content: string | null; // null = delete (a Version with deleted = true)
  source: string;
  author: string;
}

export interface GrepHit {
  path: string;
  line: number;
  text: string;
}

/**
 * The core seam (spec: "Module: brand-store"). Hides ClickHouse entirely.
 * Append-only: every write is a new Version; the current File is the latest Version.
 */
export interface BrandStore {
  listBrands(): Promise<BrandId[]>;
  /** Current (non-deleted) File paths, optionally under a folder prefix. */
  listFiles(brand: BrandId, prefix?: string): Promise<string[]>;
  readFile(brand: BrandId, path: string, version?: number): Promise<FileVersion | null>;
  writeFile(input: WriteFileInput): Promise<FileVersion>;
  history(brand: BrandId, path: string): Promise<FileVersion[]>;
  grep(brand: BrandId, pattern: string | RegExp): Promise<GrepHit[]>;
  search(brand: BrandId, query: string, k?: number): Promise<GrepHit[]>;
  readAsset(brand: BrandId, path: string): Promise<{ asset: Asset; bytes: Uint8Array } | null>;
  writeAsset(brand: BrandId, asset: Asset, bytes: Uint8Array): Promise<Asset>;
  logEvent(event: RetrievalEvent): Promise<void>;
  events(brand: BrandId): Promise<RetrievalEvent[]>;
}
