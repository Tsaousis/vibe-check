import { rm } from "node:fs/promises";
import { createBrandStore } from "@/brand-store";
import { assetsDir as defaultAssetsDir, clickhouseConfig, type ClickHouseConfig } from "./env";
import { dropDatabase, migrate } from "./migrate";
import { seedFixtureBrand } from "./seed";

/** The pre-built demo Brands. Qontext is deliberately absent: it is onboarded live in the demo. */
export const DEMO_BRANDS = ["telli", "arbio"] as const;

/**
 * Restores the exact demo state offline: drops the ClickHouse database and the Asset dir,
 * re-applies migrations and seeds only the checked-in DEMO_BRANDS snapshots.
 */
export async function resetDemo(
  opts: { clickhouse?: Partial<ClickHouseConfig>; assetsDir?: string } = {},
): Promise<{ brand: string; files: number; assets: number }[]> {
  const cfg = clickhouseConfig(opts.clickhouse);
  const dir = opts.assetsDir ?? defaultAssetsDir();
  await dropDatabase(cfg);
  await migrate(cfg);
  await rm(dir, { recursive: true, force: true });
  const store = createBrandStore({ clickhouse: cfg, assetsDir: dir });
  try {
    const out = [];
    for (const brand of DEMO_BRANDS) {
      const { written, assets } = await seedFixtureBrand(store, brand);
      out.push({ brand, files: written.length, assets: assets.length });
    }
    return out;
  } finally {
    await store.close();
  }
}
