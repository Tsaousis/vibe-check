import { createClickHouse } from "@/lib/clickhouse";
import { assetsDir, clickhouseConfig, driveAssetsConfig, type ClickHouseConfig } from "@/lib/env";
import { DriveAssets } from "./drive-assets";
import { ClickHouseBrandStore } from "./clickhouse-store";
import type { BrandStore } from "./types";

export type { BrandStore } from "./types";
export { assertBrandId, normalizePath } from "./paths";
export { MAX_GREP_PATTERN } from "./clickhouse-store";

export function createBrandStore(opts: { clickhouse?: Partial<ClickHouseConfig>; assetsDir?: string } = {}): BrandStore {
  const drive = opts.assetsDir ? null : driveAssetsConfig();
  const assets = drive ? new DriveAssets(drive) : (opts.assetsDir ?? assetsDir());
  return new ClickHouseBrandStore(createClickHouse(clickhouseConfig(opts.clickhouse)), assets);
}

const globalForStore = globalThis as unknown as { __vibeBrandStore?: BrandStore };

/** Process-wide store configured from env (survives Next.js dev hot reloads). */
export function getBrandStore(): BrandStore {
  return (globalForStore.__vibeBrandStore ??= createBrandStore());
}
