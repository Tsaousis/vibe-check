import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { BrandId } from "@/intel/types";
import type { BrandStore } from "./types";

/** Load a Brand home from a directory of Markdown files (fixtures, pre-built demo Brands). */
export async function seedFromDir(store: BrandStore, brand: BrandId, dir: string, author = "seed") {
  const walk = async (d: string): Promise<string[]> =>
    (
      await Promise.all(
        (await readdir(d, { withFileTypes: true })).map((e) =>
          e.isDirectory() ? walk(join(d, e.name)) : Promise.resolve([join(d, e.name)]),
        ),
      )
    ).flat();
  for (const file of await walk(dir)) {
    const path = relative(dir, file).split("\\").join("/");
    await store.writeFile({ brand, path, content: await readFile(file, "utf8"), source: "seed", author });
  }
}
