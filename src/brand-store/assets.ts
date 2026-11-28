import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AssetMeta } from "@/domain";
import { assertBrandId, normalizePath } from "./paths";

/** Assets live on local disk: <root>/<brand>/<path>, metadata in <root>/<brand>/.meta/<path>.json. */
export class DiskAssets {
  constructor(private readonly root: string) {}

  private file(brand: string, p: string) {
    return path.resolve(this.root, assertBrandId(brand), normalizePath(p));
  }
  private metaFile(brand: string, p: string) {
    return path.resolve(this.root, assertBrandId(brand), ".meta", normalizePath(p) + ".json");
  }

  async write(brand: string, p: string, data: Uint8Array, meta: Omit<AssetMeta, "path"> = {}): Promise<AssetMeta> {
    const rel = normalizePath(p);
    const full: AssetMeta = {
      ...meta,
      path: rel,
      sha256: createHash("sha256").update(data).digest("hex"),
      fetchedAt: meta.fetchedAt ?? new Date().toISOString(),
    };
    await mkdir(path.dirname(this.file(brand, rel)), { recursive: true });
    await writeFile(this.file(brand, rel), data);
    await mkdir(path.dirname(this.metaFile(brand, rel)), { recursive: true });
    await writeFile(this.metaFile(brand, rel), JSON.stringify(full, null, 2));
    return full;
  }

  async read(brand: string, p: string): Promise<{ data: Buffer; meta: AssetMeta } | null> {
    const rel = normalizePath(p);
    try {
      const data = await readFile(this.file(brand, rel));
      let meta: AssetMeta = { path: rel };
      try {
        meta = JSON.parse(await readFile(this.metaFile(brand, rel), "utf8"));
      } catch {}
      return { data, meta };
    } catch {
      return null;
    }
  }

  async list(brand: string): Promise<AssetMeta[]> {
    const base = path.resolve(this.root, assertBrandId(brand));
    const out: AssetMeta[] = [];
    const walk = async (dir: string) => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (dir === base && e.name === ".meta") continue;
          await walk(full);
        } else {
          const rel = path.relative(base, full).split(path.sep).join("/");
          out.push((await this.read(brand, rel))!.meta);
        }
      }
    };
    await walk(base);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
}
