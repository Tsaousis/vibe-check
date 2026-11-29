import { rm } from "node:fs/promises";
import { createBrandStore, type BrandStore } from "@/brand-store";
import type { SkillWriter } from "@/brand-service";
import { approveBrand, BRAND_GRAPH_PATH } from "@/brand-service/approve";
import { graphFromBrandHome } from "./demo-graph";
import { assetsDir as defaultAssetsDir, clickhouseConfig, type ClickHouseConfig } from "./env";
import { dropDatabase, migrate } from "./migrate";
import { seedFixtureBrand } from "./seed";
import { buildDemoSeedEvents } from "./studio";

/** The pre-built demo Brands. Qontext is deliberately absent: it is onboarded live in the demo. */
export const DEMO_BRANDS = ["telli", "arbio"] as const;

const DEMO_BRAND_NAMES: Record<(typeof DEMO_BRANDS)[number], string> = { telli: "telli", arbio: "Arbio" };

/** Keeps the checked-in Skills: approval in the demo reset never calls Gemini. */
const keepSkills: SkillWriter = { regenerate: async () => [] };

/** Approves the seeded Brand home and logs the Studio demo loop, all offline. */
async function prepareDemoBrand(store: BrandStore, brand: (typeof DEMO_BRANDS)[number], nowMs: number): Promise<void> {
  const graph = await graphFromBrandHome(store, brand, DEMO_BRAND_NAMES[brand], new Date(nowMs).toISOString());
  await store.writeFile({ brand, path: BRAND_GRAPH_PATH, content: `${JSON.stringify(graph, null, 2)}\n`, source: "seed:fixtures", author: "demo-reset" });
  await approveBrand({ store, skillWriter: keepSkills }, brand, { approvedBy: "Head of Brand", now: () => new Date(nowMs) });
  const studio = buildDemoSeedEvents(brand, nowMs, nowMs.toString(36));
  if (studio.length) await store.logEvents(studio);
}

/**
 * Restores the exact demo state offline: drops the ClickHouse database and the Asset dir,
 * re-applies migrations, seeds only the checked-in DEMO_BRANDS snapshots, approves them and
 * logs their Studio demo loop (which also fills the Clients page).
 */
export async function resetDemo(
  opts: { clickhouse?: Partial<ClickHouseConfig>; assetsDir?: string } = {},
): Promise<{ brand: string; files: number; assets: number }[]> {
  const cfg = clickhouseConfig(opts.clickhouse);
  const dir = opts.assetsDir ?? defaultAssetsDir();
  await dropDatabase(cfg);
  await migrate(cfg);
  await rm(dir, { recursive: true, force: true });
  const store = createBrandStore({ clickhouse: cfg, ...(opts.assetsDir ? { assetsDir: dir } : {}) });
  try {
    const out = [];
    for (const brand of DEMO_BRANDS) {
      const { written, assets } = await seedFixtureBrand(store, brand);
      await prepareDemoBrand(store, brand, Date.now());
      out.push({ brand, files: written.length, assets: assets.length });
    }
    return out;
  } finally {
    await store.close();
  }
}
