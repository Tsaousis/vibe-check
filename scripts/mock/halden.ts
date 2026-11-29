/**
 * Onboards the synthetic Halden Brand offline from fixtures/mock/halden/: the brand-book PDF
 * (Gemini replayed from a recorded fixture) and then the Figma library recording.
 *   npm run mock:halden [-- <brand>]      # default Brand id: halden
 *   tsx scripts/mock/halden.ts --write-fixture   # rewrite the Gemini fixture after regenerating the PDF
 * Figma's Accent/Ember (#B5552F) lands next to the brand book's Ember (#C2673E): a deliberate Conflict.
 */
import "../../src/lib/load-env";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrandStore } from "../../src/brand-store";
import type { Llm, LlmRequest } from "../../src/ai";
import { fixtureKey, RECORDINGS_DIR } from "../../src/ai/recorded";
import { importBrandbook } from "../../src/brand-service/import-brandbook";

export const HALDEN_DIR = path.resolve("fixtures/mock/halden");
const PDF_NAME = "Halden-Brand-Guidelines.pdf";
const EXTRACTION = path.resolve("scripts/mock/halden/brandbook-extraction.json");

async function writeGeminiFixture(): Promise<string> {
  const data = new Uint8Array(await readFile(path.join(HALDEN_DIR, "brand-folder", PDF_NAME)));
  const response = JSON.stringify(JSON.parse(await readFile(EXTRACTION, "utf8")), null, 2);
  let request: LlmRequest | undefined;
  const llm: Llm = {
    async generate(req) {
      request = req;
      return response;
    },
  };
  // Only the Gemini request is needed, so nothing is written anywhere.
  const store = {
    writeAsset: async (_b: string, p: string) => ({ path: p }),
    readFile: async () => null,
    writeFile: async () => ({ version: 1 }),
  } as unknown as BrandStore;
  for await (const ev of importBrandbook({ store, llm }, "halden", { pdf: { name: PDF_NAME, data } })) {
    if (ev.type === "error") throw new Error(ev.message);
  }
  if (!request) throw new Error("brand-book import never called the Llm");
  const file = path.join(RECORDINGS_DIR, "gemini", `${fixtureKey(request)}.json`);
  await mkdir(path.dirname(file), { recursive: true });
  const note = "SYNTHETIC: hand-authored extraction for the fictional Halden brand book (scripts/mock/halden/extraction.py), not a real Gemini answer.";
  await writeFile(file, JSON.stringify({ _note: note, request, response }, null, 2));
  return file;
}

async function onboard(brand: string): Promise<void> {
  process.env.VIBE_RECORDED_FIXTURES = "1";
  const [{ createBrandService }, { createBrandStore }, { getLlm, getResearch }, { onboardFigma }, { loadFigmaRecording, replayFigmaFetch }] = await Promise.all([
    import("../../src/brand-service"),
    import("../../src/brand-store"),
    import("../../src/ai"),
    import("../../src/brand-service/figma"),
    import("../../src/connectors/figma-recording"),
  ]);
  const store = createBrandStore();
  const service = createBrandService({ store, llm: getLlm(), research: getResearch() });
  const rec = await loadFigmaRecording("halden-library", path.join(HALDEN_DIR, "figma"));
  try {
    const data = new Uint8Array(await readFile(path.join(HALDEN_DIR, "brand-folder", PDF_NAME)));
    const streams = [
      service.importBrandbook(brand, { pdf: { name: PDF_NAME, data } }),
      onboardFigma({ store, fetch: replayFigmaFetch(rec) }, brand, `https://www.figma.com/design/${rec.fileKey}/Halden-Brand-Library`, { token: "replay" }),
    ];
    for (const events of streams) {
      for await (const ev of events) {
        if (ev.type === "file") console.log(`  file  ${ev.path} v${ev.version}`);
        else if (ev.type === "asset") console.log(`  asset ${ev.asset.path}`);
        else if (ev.type === "error") console.error(`  error ${ev.message}`);
        else if (ev.type === "log") console.log(`  ${ev.message}`);
      }
    }
    console.log(`${brand}: ${(await store.listFiles(brand)).length} Files, ${(await store.listAssets(brand)).length} Assets in the Brand home`);
  } finally {
    await store.close();
  }
}

if (process.argv.includes("--write-fixture")) console.log(`wrote ${path.relative(process.cwd(), await writeGeminiFixture())}`);
else await onboard(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "halden");
