// Trigger onboarding from the terminal and watch the event stream:
//   npm run onboard -- https://qontext.ai [--brand qontext] [--out data/brands] [--no-research]
//   npm run onboard -- https://qontext.ai --crawl-only --record test/fixtures/websites/qontext
//   npm run onboard -- https://qontext.ai --fixture test/fixtures/websites/qontext
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { InMemoryBrandStore } from "@/lib/brand-store";
import { crawlWebsite, fetchPublicSocials, fixtureFetcher, httpFetcher, recordingFetcher, type Fetcher } from "@/lib/connectors";
import { GeminiLlm } from "@/lib/llm";
import type { OnboardEvent } from "@/lib/types";
import { brandIdFromUrl, onboard } from "./onboard";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    brand: { type: "string" },
    out: { type: "string", default: "data/brands" },
    record: { type: "string" },
    fixture: { type: "string" },
    "crawl-only": { type: "boolean", default: false },
    "no-research": { type: "boolean", default: false },
    "max-pages": { type: "string" },
    "max-images": { type: "string" },
  },
});

const fmt = (e: OnboardEvent) => {
  switch (e.type) {
    case "reading": return `reading  [${e.kind}] ${e.url}`;
    case "found": return `found    ${e.what.padEnd(6)} ${e.value}  [src: ${e.source.kind}:${e.source.detail}]`;
    case "skipped": return `skipped  ${e.url} (${e.reason})`;
    case "file": return `file     ${e.path}`;
    case "question": return `question ${e.id}: ${e.question}\n         options: ${e.options.join(" | ")}`;
    case "done": return `done     ${e.files.length} files`;
  }
};

async function main() {
  const url = positionals[0];
  if (!url) throw new Error("usage: npm run onboard -- <url> [--brand id] [--out dir] [--record dir | --fixture dir] [--crawl-only] [--no-research]");
  const brand = values.brand ?? brandIdFromUrl(url);
  const rec = values.record ? recordingFetcher(httpFetcher(), values.record) : null;
  const fetcher: Fetcher = rec?.fetcher ?? (values.fixture ? fixtureFetcher(values.fixture) : httpFetcher());
  const maxPages = values["max-pages"] ? Number(values["max-pages"]) : undefined;
  const maxImages = values["max-images"] ? Number(values["max-images"]) : undefined;
  const t0 = Date.now();
  const log = (e: OnboardEvent) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s ${fmt(e)}`);

  if (values["crawl-only"]) {
    const site = await crawlWebsite(brand, url, { fetcher, maxPages, maxImages, onEvent: log });
    if (!values["no-research"]) await fetchPublicSocials(brand, site.socialLinks, { fetcher, onEvent: log });
  } else {
    const store = new InMemoryBrandStore();
    for await (const e of onboard({ store, llm: new GeminiLlm(), fetcher }, url, { brand, research: !values["no-research"], maxPages, maxImages })) log(e);
    const dir = join(values.out!, brand);
    for (const path of await store.listFiles(brand)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      const { content } = (await store.readFile(brand, path))!;
      await writeFile(join(dir, path), content);
      for (const [, asset] of content.matchAll(/`(assets\/[^`]+)`/g)) {
        const stored = await store.readAsset(brand, asset);
        if (!stored) continue;
        await mkdir(dirname(join(dir, asset)), { recursive: true });
        await writeFile(join(dir, asset), stored.bytes);
      }
    }
    console.log(`wrote Brand home to ${dir}`);
  }
  await rec?.flush();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
