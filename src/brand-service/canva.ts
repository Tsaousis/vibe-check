import sharp from "sharp";
import { setFrontmatterField, type AssetMeta, type BrandId, type FilePath } from "@/domain";
import type { BrandStore } from "@/brand-store";
import {
  describeDesign,
  fetchCanvaLibrary,
  type CanvaDesign,
  type CanvaFetch,
  type CanvaLibrary,
  type CanvaOptions,
  type CanvaThumbnail,
} from "@/connectors/canva";
import { dominantColors } from "@/intel/brand-police/media";
import { deltaE2000, rgbToHex, rgbToLab, type Rgb } from "@/intel/brand-police/color";
import type { OnboardEvent } from "./types";

/**
 * Turns a Canva library into Brand home Files and Assets, without an LLM:
 * - every design's PNG export -> Assets `assets/canva/<slug>[-p<n>].png` + `exemplary/canva-<slug>.md`;
 * - large flat colours measured in those exports -> an observed (medium Confidence) section in identity/colors.md;
 * - brand templates and uploaded images -> references/canva.md (+ thumbnail Assets).
 * The Connect API exposes no Brand Kit colours, fonts or logos, so nothing is claimed about them.
 * Every Rule is tagged `[src: canva:<design url>]`; each File gets one marked "From Canva" section
 * that is replaced on re-import, so an unchanged design writes no new Version.
 */

export const CANVA_AUTHOR = "canva-connector";
const START = "<!-- canva:start -->";
const END = "<!-- canva:end -->";
const SOURCE = "canva";

export interface CanvaImportDeps {
  store: BrandStore;
  /** Downloads PNG exports and thumbnails (pre-signed URLs, no token). */
  fetch?: CanvaFetch;
}

function slug(s: string): string {
  return (
    s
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

function oneLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, " ").replace(/\]/g, ")").trim();
}

function yamlString(s: string): string {
  return JSON.stringify(oneLine(s));
}

const tag = (url: string) => `[src: canva:${url}]`;
const day = (epochSeconds?: number) => (epochSeconds ? new Date(epochSeconds * 1000).toISOString().slice(0, 10) : undefined);

/** Replaces the marked Canva section, appends it, or creates the File around it. */
export function mergeCanvaSection(
  existing: string | null,
  sectionText: string,
  create: { title: string; howToUse: string; confidence: "high" | "medium" },
  today = new Date().toISOString().slice(0, 10),
): string {
  if (existing == null) {
    return `---\nhow_to_use: ${yamlString(create.howToUse)}\nconfidence: ${create.confidence}\nupdated: ${today}\nsource: canva\n---\n\n# ${create.title}\n\n${sectionText}\n`;
  }
  const s = existing.indexOf(START);
  const e = existing.indexOf(END);
  const merged =
    s !== -1 && e > s ? existing.slice(0, s) + sectionText + existing.slice(e + END.length) : `${existing.replace(/\s+$/, "")}\n\n${sectionText}\n`;
  return merged === existing ? existing : setFrontmatterField(merged, "updated", today);
}

function section(body: string[]): string {
  return [START, "## From Canva", "", ...body, END].join("\n");
}

/** Large flat colours (>= 12% of the image) in a PNG, via the brand-police colour analysis. */
async function flatColours(bytes: Uint8Array): Promise<{ rgb: Rgb; share: number }[]> {
  try {
    const { data, info } = await sharp(bytes).resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return dominantColors({ label: "canva", jpeg: Buffer.alloc(0), rgb: { data, width: info.width, height: info.height } });
  } catch {
    return [];
  }
}

interface DesignImport {
  design: CanvaDesign;
  slug: string;
  assets: AssetMeta[];
  colours: { hex: string; rgb: Rgb; share: number }[];
}

function exemplarySection(d: DesignImport): string {
  const { design } = d;
  const edited = day(design.updatedAt);
  const body = [
    `Imported from the Canva design [${oneLine(design.title)}](${design.url}) (${describeDesign(design)}${edited ? `, last edited ${edited}` : ""}). ${tag(design.url)}`,
    "",
  ];
  for (const [i, a] of d.assets.entries()) body.push(`![${oneLine(design.title)}, page ${i + 1}](${a.path})`, "");
  body.push("### What it shows", "");
  if (d.assets.length) body.push(`- ${d.assets.length === 1 ? "Exported page" : `${d.assets.length} exported pages`}: ${d.assets.map((a) => `\`${a.path}\``).join(", ")}. ${tag(design.url)}`);
  else body.push(`- No PNG export${design.exportError ? ` (${oneLine(design.exportError)})` : ""}; open the design in Canva to see it. ${tag(design.url)}`);
  if (d.colours.length) {
    body.push(`- Large flat colours in the export: ${d.colours.map((c) => `${c.hex} (${Math.round(c.share * 100)}%)`).join(", ")}. ${tag(design.url)}`);
  }
  return section(body);
}

/** Colours that cover a large flat area in at least one export, merged across designs. */
function coloursSection(imports: DesignImport[]): string | null {
  const merged: { rgb: Rgb; hex: string; designs: DesignImport[]; share: number }[] = [];
  for (const d of imports) {
    for (const c of d.colours) {
      const hit = merged.find((m) => deltaE2000(rgbToLab(m.rgb), rgbToLab(c.rgb)) < 6);
      if (hit) {
        if (!hit.designs.includes(d)) hit.designs.push(d);
        hit.share = Math.max(hit.share, c.share);
      } else merged.push({ rgb: c.rgb, hex: c.hex, designs: [d], share: c.share });
    }
  }
  if (!merged.length) return null;
  merged.sort((a, b) => b.designs.length - a.designs.length || b.share - a.share);
  const body = [
    "Measured from the PNG exports of the brand's Canva designs (pixel analysis, Confidence medium). The Canva Connect API does not expose the Brand Kit, so these are observed colours, not declared ones.",
    "",
  ];
  for (const m of merged) {
    const names = m.designs.map((d) => `"${oneLine(d.design.title)}"`).join(", ");
    body.push(`- ${m.hex} fills a large flat area in ${m.designs.length} of ${imports.length} Canva designs (${names}). ${tag(m.designs[0].design.url)}`);
  }
  return section(body);
}

function referencesSection(lib: CanvaLibrary, thumbs: Map<string, AssetMeta>): string | null {
  if (!lib.brandTemplates.length && !lib.images.length) return null;
  const body: string[] = [];
  if (lib.brandTemplates.length) {
    body.push("### Brand templates", "", "The brand's approved Canva starting points. Start new on-brand designs from these.", "");
    for (const t of lib.brandTemplates) {
      const thumb = thumbs.get(`template:${t.id}`);
      const desc = t.description ? `: ${oneLine(t.description)}` : "";
      body.push(`- Brand template "${oneLine(t.title)}"${desc}${thumb ? ` (thumbnail \`${thumb.path}\`)` : ""}. ${tag(t.viewUrl)}`);
    }
    body.push("");
  }
  if (lib.images.length) {
    body.push("### Uploaded images", "");
    for (const i of lib.images) {
      const thumb = thumbs.get(`image:${i.id}`);
      const tags = i.tags.length ? ` (tags: ${i.tags.map(oneLine).join(", ")})` : "";
      body.push(`- Uploaded image "${oneLine(i.name)}"${tags}${thumb ? `, thumbnail \`${thumb.path}\`` : ""}. ${tag(`https://www.canva.com/folder/${i.folderId}`)}`);
    }
    body.push("");
  }
  return section(body);
}

/** Writes the library into the Brand home, streaming onboarding events. */
export async function* importCanvaLibrary(deps: CanvaImportDeps, brand: BrandId, lib: CanvaLibrary): AsyncGenerator<OnboardEvent> {
  const { store } = deps;
  const fetchImpl: CanvaFetch = deps.fetch ?? ((url, init) => fetch(url, init));
  for (const s of lib.skipped) yield { type: "log", message: `Canva: skipped ${s}`, source: SOURCE };

  const download = async (url: string): Promise<Uint8Array | null> => {
    const res = await fetchImpl(url).catch(() => null);
    return res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  };

  const imports: DesignImport[] = [];
  const usedSlugs = new Set<string>();
  for (const design of lib.designs) {
    let s = slug(design.title);
    if (usedSlugs.has(s)) s = `${s}-${slug(design.id)}`;
    usedSlugs.add(s);
    const d: DesignImport = { design, slug: s, assets: [], colours: [] };
    // Fall back to the design thumbnail when the PNG export failed (e.g. missing design:content:read).
    const urls = design.exports.length ? design.exports : design.thumbnail ? [design.thumbnail.url] : [];
    for (const [i, url] of urls.entries()) {
      const bytes = await download(url);
      if (!bytes) {
        yield { type: "error", message: `Canva: could not download page ${i + 1} of "${design.title}"`, source: SOURCE };
        continue;
      }
      const name = urls.length === 1 ? `assets/canva/${s}.png` : `assets/canva/${s}-p${i + 1}.png`;
      const meta = await store.writeAsset(brand, name, bytes, { originalUrl: design.url, contentType: "image/png" });
      d.assets.push(meta);
      yield { type: "asset", asset: meta };
      if (i === 0) d.colours = (await flatColours(bytes)).map((c) => ({ ...c, hex: rgbToHex(c.rgb) }));
    }
    imports.push(d);
  }

  const thumbs = new Map<string, AssetMeta>();
  const thumbJobs: [string, string, CanvaThumbnail | undefined][] = [
    ...lib.brandTemplates.map((t): [string, string, CanvaThumbnail | undefined] => [`template:${t.id}`, `assets/canva/templates/${slug(t.title)}.png`, t.thumbnail]),
    ...lib.images.map((i): [string, string, CanvaThumbnail | undefined] => [`image:${i.id}`, `assets/canva/images/${slug(i.name)}-${slug(i.id)}.png`, i.thumbnail]),
  ];
  for (const [key, name, thumb] of thumbJobs) {
    if (!thumb) continue;
    const bytes = await download(thumb.url);
    if (!bytes) continue;
    const meta = await store.writeAsset(brand, name, bytes, { originalUrl: thumb.url, contentType: "image/png" });
    thumbs.set(key, meta);
    yield { type: "asset", asset: meta };
  }

  const writes: [FilePath, string | null, { title: string; howToUse: string; confidence: "high" | "medium" }][] = imports.map((d) => [
    `exemplary/canva-${d.slug}.md`,
    exemplarySection(d),
    {
      title: `Exemplary Canva design: ${oneLine(d.design.title)}`,
      howToUse: `An approved Canva design (${describeDesign(d.design)}). Match its layout, colour balance and type hierarchy; don't copy it verbatim.`,
      confidence: "high",
    },
  ]);
  writes.push(["identity/colors.md", coloursSection(imports), { title: "Colours", howToUse: "Use only these colours. Never introduce new hues.", confidence: "medium" }]);
  writes.push([
    "references/canva.md",
    referencesSection(lib, thumbs),
    { title: "Canva library", howToUse: "The brand's Canva brand templates and uploaded images. Start new designs from a brand template.", confidence: "high" },
  ]);

  const files: string[] = [];
  for (const [path, text, create] of writes) {
    if (!text) continue;
    const current = await store.readFile(brand, path);
    const next = mergeCanvaSection(current?.content ?? null, text, create);
    files.push(path);
    if (current?.content === next) {
      yield { type: "log", message: `Canva: ${path} unchanged`, source: SOURCE };
      continue;
    }
    const v = await store.writeFile({ brand, path, content: next, source: SOURCE, author: CANVA_AUTHOR });
    yield { type: "file", path, version: v.version };
  }
  yield { type: "done", brand, files };
}

/** Connector + import in one stream: what onboarding's Canva toggle runs. */
export async function* onboardCanva(deps: CanvaImportDeps, brand: BrandId, opts: CanvaOptions = {}): AsyncGenerator<OnboardEvent> {
  const logs: string[] = [];
  let lib: CanvaLibrary;
  try {
    lib = await fetchCanvaLibrary({ fetch: deps.fetch, ...opts }, (m) => logs.push(m));
  } catch (e) {
    for (const message of logs) yield { type: "log", message, source: SOURCE };
    yield { type: "error", message: (e as Error).message, source: SOURCE };
    return;
  }
  for (const message of logs) yield { type: "log", message, source: SOURCE };
  yield* importCanvaLibrary(deps, brand, lib);
}
