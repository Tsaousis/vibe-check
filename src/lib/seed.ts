import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { assertBrandId, type BrandStore } from "@/brand-store";

export const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures/brands");

function assertContained(root: string, target: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Path escapes base directory: ${target}`);
  }
  return resolvedTarget;
}

async function resolveContainedRealFile(root: string, target: string): Promise<string> {
  const safeTarget = assertContained(root, target);
  const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(safeTarget)]);
  if (!realTarget.startsWith(realRoot + path.sep)) {
    throw new Error(`Symlink escapes base directory: ${target}`);
  }
  return realTarget;
}

async function walk(dir: string, root: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
    const full = assertContained(root, path.resolve(dir, e.name));
    if (e.isDirectory()) out.push(...(await walk(full, root)));
    else if (e.isFile()) out.push(full);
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
  const safeBrand = assertBrandId(brand);
  const base = assertContained(FIXTURES_DIR, path.resolve(FIXTURES_DIR, safeBrand));
  const filesDir = assertContained(base, path.resolve(base, "files"));
  const written: string[] = [];
  for (const full of await walk(filesDir, filesDir)) {
    const safeFull = await resolveContainedRealFile(filesDir, full);
    const rel = path.relative(filesDir, full).split(path.sep).join("/");
    const content = await readFile(safeFull, "utf8");
    const current = await store.readFile(safeBrand, rel);
    if (current?.content === content) continue;
    await store.writeFile({ brand: safeBrand, path: rel, content, source: "seed", author: "fixture" });
    written.push(rel);
  }
  const assets: string[] = [];
  // Optional assets.json maps "assets/<path>" to the Asset's original URL.
  const assetsJsonPath = assertContained(base, path.resolve(base, "assets.json"));
  const origins: Record<string, string> = await resolveContainedRealFile(base, assetsJsonPath)
    .then((safePath) => readFile(safePath, "utf8"))
    .then(JSON.parse, () => ({}));
  const assetsDir = assertContained(base, path.resolve(base, "assets"));
  for (const full of await walk(assetsDir, assetsDir)) {
    const safeFull = await resolveContainedRealFile(assetsDir, full);
    const rel = "assets/" + path.relative(assetsDir, full).split(path.sep).join("/");
    await store.writeAsset(safeBrand, rel, await readFile(safeFull), { originalUrl: origins[rel] ?? `fixture:${safeBrand}/${rel}` });
    assets.push(rel);
  }
  return { written, assets };
}
