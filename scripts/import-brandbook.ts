import "../src/lib/load-env";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createBrandService } from "../src/brand-service";
import { createBrandStore } from "../src/brand-store";
import { getLlm, getResearch } from "../src/ai";
import { snapshotBrand } from "../src/lib/snapshot";

// npm run import:brandbook -- <brand> <url|file.pdf> [more targets...] [--snapshot]
const args = process.argv.slice(2);
const snapshot = args.includes("--snapshot");
const [brand, ...targets] = args.filter((a) => !a.startsWith("--"));
if (!brand || targets.length === 0) {
  console.error("Usage: npm run import:brandbook -- <brand> <url|file.pdf> [...] [--snapshot]");
  process.exit(1);
}
const store = createBrandStore();
const service = createBrandService({ store, llm: getLlm(), research: getResearch() });
try {
  for (const target of targets) {
    const isPdf = /\.pdf($|\?)/i.test(target);
    const input = !isPdf
      ? { url: target }
      : /^https?:\/\//i.test(target)
        ? { pdf: target }
        : { pdf: { name: path.basename(target), data: new Uint8Array(await readFile(target)) } };
    for await (const ev of service.importBrandbook(brand, input)) {
      if (ev.type === "log") console.log(`  ${ev.message}`);
      else if (ev.type === "asset") console.log(`  asset ${ev.asset.path}`);
      else if (ev.type === "file") console.log(`  file  ${ev.path} v${ev.version}`);
      else if (ev.type === "error") console.error(`  error ${ev.message}`);
      else if (ev.type === "done") console.log(`${brand}: ${ev.files.length} Files written from ${target}`);
    }
  }
  if (snapshot) {
    const { files, assets } = await snapshotBrand(store, brand);
    console.log(`Snapshot: fixtures/brands/${brand}/ (${files} Files, ${assets} Assets)`);
  }
} finally {
  await store.close();
}
