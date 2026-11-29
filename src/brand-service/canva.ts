import sharp from "sharp";
import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { AssetMeta, BrandId, RawSource } from "@/domain";
import {
  canvaRawSources,
  describeDesign,
  fetchCanvaLibrary,
  type CanvaDesign,
  type CanvaFetch,
  type CanvaLibrary,
  type CanvaOptions,
  type CanvaThumbnail,
} from "@/connectors/canva";
import { dominantColors } from "@/intel/brand-police/media";
import { rgbToHex } from "@/intel/brand-police/color";
import { compileConnectedSources } from "./compile-sources";
import type { OnboardEvent } from "./types";

const SOURCE = "canva";

export interface CanvaImportDeps {
  store: BrandStore;
  llm: Llm;
  fetch?: CanvaFetch;
}

function slug(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/ø/g, "o")
      .replace(/æ/g, "ae")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/, "") || "design"
  );
}

async function observedColours(bytes: Uint8Array): Promise<string[]> {
  try {
    const { data, info } = await sharp(bytes).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return dominantColors({ label: "canva", jpeg: Buffer.alloc(0), rgb: { data, width: info.width, height: info.height } })
      .filter((colour) => colour.share >= 0.12)
      .map((colour) => `${rgbToHex(colour.rgb)} (${Math.round(colour.share * 100)}% of the exported page)`);
  } catch {
    return [];
  }
}

async function download(fetchImpl: CanvaFetch, url: string): Promise<Uint8Array | null> {
  const response = await fetchImpl(url).catch(() => null);
  return response?.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

async function saveThumbnail(
  deps: CanvaImportDeps,
  brand: BrandId,
  fetchImpl: CanvaFetch,
  path: string,
  thumbnail: CanvaThumbnail | undefined,
): Promise<AssetMeta | null> {
  if (!thumbnail) return null;
  const bytes = await download(fetchImpl, thumbnail.url);
  if (!bytes) return null;
  return deps.store.writeAsset(brand, path, bytes, { originalUrl: thumbnail.url, contentType: "image/png" });
}

/** Saves Canva media as Assets, then compiles its sourced observations into the five-pillar Brand. */
export async function* importCanvaLibrary(
  deps: CanvaImportDeps,
  brand: BrandId,
  library: CanvaLibrary,
  now = new Date(),
): AsyncGenerator<OnboardEvent> {
  for (const skipped of library.skipped) yield { type: "log", message: `Canva: skipped ${skipped}`, source: SOURCE };
  const fetchImpl: CanvaFetch = deps.fetch ?? ((url, init) => fetch(url, init));
  const sourceNotes = new Map<string, string[]>();
  const templateNotes: string[] = [];
  const imageNotes: string[] = [];
  const usedSlugs = new Set<string>();

  for (const design of library.designs) {
    let designSlug = slug(design.title);
    if (usedSlugs.has(designSlug)) designSlug = `${designSlug}-${slug(design.id)}`;
    usedSlugs.add(designSlug);
    const urls = design.exports.length ? design.exports : design.thumbnail ? [design.thumbnail.url] : [];
    const notes = [`Design metadata: ${describeDesign(design)}.`];
    for (const [index, url] of urls.entries()) {
      const bytes = await download(fetchImpl, url);
      if (!bytes) {
        yield { type: "error", message: `Canva: could not download page ${index + 1} of "${design.title}"`, source: SOURCE };
        continue;
      }
      const path = urls.length === 1 ? `assets/canva/${designSlug}.png` : `assets/canva/${designSlug}-p${index + 1}.png`;
      const asset = await deps.store.writeAsset(brand, path, bytes, { originalUrl: design.url, contentType: "image/png" });
      yield { type: "asset", asset };
      notes.push(`Exported page ${index + 1}: ${path}.`);
      const colours = await observedColours(bytes);
      if (colours.length) notes.push(`Observed large flat colours: ${colours.join(", ")}.`);
    }
    sourceNotes.set(design.url, notes);
  }

  for (const template of library.brandTemplates) {
    const asset = await saveThumbnail(
      deps,
      brand,
      fetchImpl,
      `assets/canva/templates/${slug(template.title)}.png`,
      template.thumbnail,
    );
    if (asset) {
      yield { type: "asset", asset };
      templateNotes.push(`${template.title} thumbnail: ${asset.path}.`);
    }
  }
  for (const image of library.images) {
    const asset = await saveThumbnail(
      deps,
      brand,
      fetchImpl,
      `assets/canva/images/${slug(image.name)}-${slug(image.id)}.png`,
      image.thumbnail,
    );
    if (asset) {
      yield { type: "asset", asset };
      imageNotes.push(`${image.name} thumbnail: ${asset.path}.`);
    }
  }

  const sources: RawSource[] = canvaRawSources(brand, library, now.toISOString()).map((source) => ({
    ...source,
    text: [
      source.text,
      ...(sourceNotes.get(source.url) ?? []),
      ...(source.url.endsWith("/brand-templates") ? templateNotes : []),
      ...(source.url.endsWith("/folder/uploads") ? imageNotes : []),
    ].join("\n"),
  }));
  yield { type: "log", message: `Canva: compiling ${sources.length} Sources into the five-pillar Brand`, source: SOURCE };
  yield* compileConnectedSources(deps, brand, sources, now);
}

/** Connector plus five-pillar compilation for onboarding and `npm run canva`. */
export async function* onboardCanva(
  deps: CanvaImportDeps,
  brand: BrandId,
  options: CanvaOptions = {},
): AsyncGenerator<OnboardEvent> {
  const logs: string[] = [];
  let library: CanvaLibrary;
  try {
    library = await fetchCanvaLibrary({ fetch: deps.fetch, ...options }, (message) => logs.push(message));
  } catch (error) {
    for (const message of logs) yield { type: "log", message, source: SOURCE };
    yield { type: "error", message: (error as Error).message, source: SOURCE };
    return;
  }
  for (const message of logs) yield { type: "log", message, source: SOURCE };
  yield* importCanvaLibrary(deps, brand, library);
}
