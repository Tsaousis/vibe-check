import { readdir, readFile, realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import type { BrandId } from "@/intel/types";
import type { BrandStore } from "./types";

/** Load a Brand home from a directory of Markdown files (fixtures, pre-built demo Brands). */
export async function seedFromDir(store: BrandStore, brand: BrandId, dir: string, author = "seed") {
  const root = resolve(dir);
  const realRoot = await realpath(root);
  const walk = async (d: string): Promise<string[]> => {
    const entries = await readdir(d, { withFileTypes: true });
    const out: string[] = [];
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = resolve(d, e.name);
      if (!full.startsWith(root + sep)) {
        throw new Error(`Path escapes seed directory: ${full}`);
      }
      if (e.isDirectory()) out.push(...(await walk(full)));
      else if (e.isFile()) out.push(full);
    }
    return out;
  };
  for (const file of await walk(root)) {
    const realFile = await realpath(file);
    if (!realFile.startsWith(realRoot + sep)) {
      throw new Error(`Symlink escapes seed directory: ${file}`);
    }
    const path = relative(root, file).split("\\").join("/");
    await store.writeFile({ brand, path, content: await readFile(realFile, "utf8"), source: "seed", author });
  }
}
