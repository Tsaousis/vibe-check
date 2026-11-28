import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertBrandId, type BrandStore } from "@/brand-store";
import { FIXTURES_DIR } from "./seed";

/**
 * Writes a Brand's current Files and Assets to fixtures/brands/<brand>/ (replacing what is there),
 * so a Brand home built through onboarding can be curated by hand and seeded offline.
 */
export async function snapshotBrand(store: BrandStore, brand: string, dir = FIXTURES_DIR): Promise<{ files: number; assets: number }> {
  const base = path.join(dir, assertBrandId(brand));
  await rm(base, { recursive: true, force: true });
  const files = await store.listFiles(brand);
  for (const f of files) {
    const file = await store.readFile(brand, f.path);
    if (!file) continue;
    const out = path.join(base, "files", f.path);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, file.content);
  }
  const assets = await store.listAssets(brand);
  const origins: Record<string, string> = {};
  for (const meta of assets) {
    const asset = await store.readAsset(brand, meta.path);
    if (!asset) continue;
    const rel = meta.path.replace(/^assets\//, "");
    const out = path.join(base, "assets", rel);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, asset.data);
    if (meta.originalUrl) origins[meta.path] = meta.originalUrl;
  }
  if (Object.keys(origins).length) await writeFile(path.join(base, "assets.json"), JSON.stringify(origins, null, 2) + "\n");
  return { files: files.length, assets: assets.length };
}
