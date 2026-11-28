import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { BrandStore } from "@/brand-store";

export const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures/brands");

async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

export async function fixtureBrands(): Promise<string[]> {
  return (await readdir(FIXTURES_DIR, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
}

/**
 * Seeds a fixture Brand home from fixtures/brands/<brand>/{files,assets}.
 * Idempotent: a File gets a new Version only if its content changed.
 */
export async function seedFixtureBrand(store: BrandStore, brand: string): Promise<{ written: string[]; assets: string[] }> {
  const base = path.join(FIXTURES_DIR, brand);
  const written: string[] = [];
  for (const full of await walk(path.join(base, "files"))) {
    const rel = path.relative(path.join(base, "files"), full).split(path.sep).join("/");
    const content = await readFile(full, "utf8");
    const current = await store.readFile(brand, rel);
    if (current?.content === content) continue;
    await store.writeFile({ brand, path: rel, content, source: "seed", author: "fixture" });
    written.push(rel);
  }
  const assets: string[] = [];
  // Optional assets.json maps "assets/<path>" to the Asset's original URL.
  const origins: Record<string, string> = await readFile(path.join(base, "assets.json"), "utf8").then(JSON.parse, () => ({}));
  for (const full of await walk(path.join(base, "assets"))) {
    const rel = "assets/" + path.relative(path.join(base, "assets"), full).split(path.sep).join("/");
    await store.writeAsset(brand, rel, await readFile(full), { originalUrl: origins[rel] ?? `fixture:${brand}/${rel}` });
    assets.push(rel);
  }
  return { written, assets };
}
