import { createClickHouse } from "@/lib/clickhouse";
import { assetsDir, clickhouseConfig, type ClickHouseConfig } from "@/lib/env";
import { ClickHouseBrandStore } from "./clickhouse-store";
import type { BrandStore } from "./types";

export type { BrandStore } from "./types";
export { assertBrandId, normalizePath } from "./paths";
export { MAX_GREP_PATTERN } from "./clickhouse-store";

export function createBrandStore(opts: { clickhouse?: Partial<ClickHouseConfig>; assetsDir?: string } = {}): BrandStore {
  return new ClickHouseBrandStore(createClickHouse(clickhouseConfig(opts.clickhouse)), opts.assetsDir ?? assetsDir());
}

const globalForStore = globalThis as unknown as { __vibeBrandStore?: BrandStore };

/** Process-wide store configured from env (survives Next.js dev hot reloads). */
export function getBrandStore(): BrandStore {
  return (globalForStore.__vibeBrandStore ??= createBrandStore());
}
