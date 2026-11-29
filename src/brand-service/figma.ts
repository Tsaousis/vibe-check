import { escapeTableCell, setFrontmatterField, type AssetMeta, type BrandId, type FilePath } from "@/domain";
import type { BrandStore } from "@/brand-store";
import {
  assertFigmaImageUrl,
  describeTextStyle,
  fetchFigmaLibrary,
  figmaSourceDetail,
  type FetchLike,
  type FigmaLibrary,
  type FigmaOptions,
} from "@/connectors/figma";
import type { OnboardEvent } from "./types";

/**
 * Turns a Figma library into the Brand's identity Files and logo Assets.
 * Figma styles are the design team's explicit decisions, so every Rule is tagged
 * `[src: figma:<fileKey>/<style>]` with high Confidence and no LLM is involved.
 * Each File gets one marked "From Figma" section that is replaced on re-import (new Version only on change).
 */

export const FIGMA_AUTHOR = "figma-connector";
const START = "<!-- figma:start -->";
const END = "<!-- figma:end -->";

export interface FigmaImportDeps {
  store: BrandStore;
  /** Used to download logo exports (Figma render URLs need no token). */
  fetch?: FetchLike;
}

const TEMPLATES: Record<string, { title: string; howToUse: string }> = {
  "identity/colors.md": { title: "Colours", howToUse: "Use only these colours. Never introduce new hues." },
  "identity/typography.md": { title: "Typography", howToUse: "Use these fonts and sizes for every text element in images, videos and slides." },
  "identity/logo.md": { title: "Logo", howToUse: "Use the logo Assets as-is: never recolour, stretch or add effects." },
  "identity/tokens.md": { title: "Design tokens", howToUse: "Use these values (radii, spacing, sizes) when laying out images, slides and UI." },
};

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "logo";
}

/** Style names and descriptions are free text; a line break would split a Rule. */
function oneLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, " ").trim();
}

function nodeUrl(lib: FigmaLibrary, nodeId: string): string {
  return `${lib.fileUrl}?node-id=${nodeId.replace(/:/g, "-")}`;
}

function tag(lib: FigmaLibrary, name: string): string {
  return `[src: figma:${figmaSourceDetail(lib.fileKey, name)}]`;
}

function section(lib: FigmaLibrary, body: string[]): string {
  return [
    START,
    "## From Figma",
    "",
    `Imported from the Figma file [${lib.fileName}](${lib.fileUrl}). Figma styles are the design team's own decisions: Confidence high.`,
    "",
    ...body,
    END,
  ].join("\n");
}

function colorsSection(lib: FigmaLibrary): string | null {
  const colorVars = lib.variables.filter((v) => v.type === "COLOR");
  if (!lib.colors.length && !colorVars.length) return null;
  const body: string[] = [];
  if (lib.colors.length) {
    body.push("| Name | Hex | Use |", "| --- | --- | --- |");
    for (const c of lib.colors) body.push(`| ${escapeTableCell(c.name)} | ${c.hex} | ${escapeTableCell(c.description ?? "")} |`);
    body.push("", "### Rules", "");
    for (const c of lib.colors) {
      const alpha = c.opacity < 1 ? ` at ${Math.round(c.opacity * 100)}% opacity` : "";
      body.push(`- ${oneLine(c.name)} is ${c.hex}${alpha}${c.description ? ` (${oneLine(c.description)})` : ""}. ${tag(lib, c.name)}`);
    }
  }
  if (colorVars.length) {
    body.push("", "### Colour variables", "");
    for (const v of colorVars) body.push(`- \`${v.name}\` = ${v.value}. ${tag(lib, `${v.collection}/${v.name}`)}`);
  }
  return section(lib, body);
}

function typographySection(lib: FigmaLibrary): string | null {
  if (!lib.texts.length) return null;
  const families = [...new Set(lib.texts.map((t) => t.fontFamily).filter(Boolean))];
  const body = lib.texts.map((t) => {
    const details = describeTextStyle(t).split(", ").slice(1).join(", ");
    return `- ${oneLine(t.name)}: **${t.fontFamily}**${details ? `, ${details}` : ""}${t.description ? ` (${oneLine(t.description)})` : ""}. ${tag(lib, t.name)}`;
  });
  if (families.length) body.push(`- Typefaces in the Figma library: ${families.join(", ")}. Use no others. ${tag(lib, "text styles")}`);
  return section(lib, body);
}

function tokensSection(lib: FigmaLibrary): string | null {
  const vars = lib.variables.filter((v) => v.type !== "COLOR");
  if (!vars.length) return null;
  return section(lib, vars.map((v) => `- \`${v.name}\` (${v.type.toLowerCase()}) = ${v.value}. ${tag(lib, `${v.collection}/${v.name}`)}`));
}

function logoSection(lib: FigmaLibrary, assets: { name: string; meta: AssetMeta }[]): string | null {
  if (!assets.length) return null;
  const body: string[] = [];
  for (const a of assets) body.push(`![${a.name}](${a.meta.path})`, "");
  for (const a of assets) body.push(`- Logo "${a.name}" is \`${a.meta.path}\`, exported from Figma. ${tag(lib, a.name)}`);
  return section(lib, body);
}

/** Replaces the marked Figma section, appends it, or creates the File around it. */
export function mergeFigmaSection(existing: string | null, path: FilePath, sectionText: string, today = new Date().toISOString().slice(0, 10)): string {
  if (existing == null) {
    const t = TEMPLATES[path] ?? { title: path, howToUse: "Imported from Figma." };
    return `---\nhow_to_use: ${JSON.stringify(t.howToUse)}\nconfidence: high\nupdated: ${today}\nsource: figma\n---\n\n# ${t.title}\n\n${sectionText}\n`;
  }
  const s = existing.indexOf(START);
  const e = existing.indexOf(END);
  const merged =
    s !== -1 && e > s ? existing.slice(0, s) + sectionText + existing.slice(e + END.length) : `${existing.replace(/\s+$/, "")}\n\n${sectionText}\n`;
  return merged === existing ? existing : setFrontmatterField(merged, "updated", today);
}

const MAX_LOGO_BYTES = 10 * 1024 * 1024;

/** Writes the library into the Brand home, streaming onboarding events. */
export async function* importFigmaLibrary(deps: FigmaImportDeps, brand: BrandId, lib: FigmaLibrary): AsyncGenerator<OnboardEvent> {
  const { store } = deps;
  const fetchImpl = deps.fetch ?? ((url: string) => fetch(assertFigmaImageUrl(url).toString(), { redirect: "error" }));
  const source = `figma:${lib.fileKey}`;
  for (const s of lib.skipped) yield { type: "log", message: `Figma: skipped ${s}`, source };

  const assets: { name: string; meta: AssetMeta }[] = [];
  const used = new Set<string>();
  for (const logo of lib.logos) {
    let name = `assets/logo/figma-${slug(logo.name)}`;
    while (used.has(name)) name += `-${slug(logo.nodeId)}`;
    used.add(name);
    let safeUrl: string;
    try {
      safeUrl = assertFigmaImageUrl(logo.url).toString();
    } catch (e) {
      yield { type: "error", message: `Figma: blocked unsafe logo URL for "${logo.name}" (${(e as Error).message})`, source };
      continue;
    }
    const res = await fetchImpl(safeUrl);
    if (!res.ok) {
      yield { type: "error", message: `Figma: could not download logo "${logo.name}" (${res.status})`, source };
      continue;
    }
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.byteLength > MAX_LOGO_BYTES) {
      yield { type: "error", message: `Figma: logo "${logo.name}" exceeds ${MAX_LOGO_BYTES} byte limit`, source };
      continue;
    }
    const meta = await store.writeAsset(brand, `${name}.${logo.format}`, data, {
      originalUrl: nodeUrl(lib, logo.nodeId),
      contentType: logo.format === "svg" ? "image/svg+xml" : "image/png",
    });
    assets.push({ name: logo.name, meta });
    yield { type: "asset", asset: meta };
  }

  const sections: [FilePath, string | null][] = [
    ["identity/colors.md", colorsSection(lib)],
    ["identity/typography.md", typographySection(lib)],
    ["identity/tokens.md", tokensSection(lib)],
    ["identity/logo.md", logoSection(lib, assets)],
  ];
  const files: string[] = [];
  for (const [path, text] of sections) {
    if (!text) continue;
    const current = await store.readFile(brand, path);
    const next = mergeFigmaSection(current?.content ?? null, path, text);
    files.push(path);
    if (current?.content === next) {
      yield { type: "log", message: `Figma: ${path} unchanged`, source };
      continue;
    }
    const v = await store.writeFile({ brand, path, content: next, source, author: FIGMA_AUTHOR });
    yield { type: "file", path, version: v.version };
  }
  yield { type: "done", brand, files };
}

/** Connector + import in one stream: what onboarding's "Connect my sources" Figma toggle runs. */
export async function* onboardFigma(deps: FigmaImportDeps, brand: BrandId, target: string, opts: FigmaOptions = {}): AsyncGenerator<OnboardEvent> {
  const logs: string[] = [];
  let lib: FigmaLibrary;
  try {
    lib = await fetchFigmaLibrary(target, { fetch: deps.fetch, ...opts }, (m) => logs.push(m));
  } catch (e) {
    for (const message of logs) yield { type: "log", message, source: "figma" };
    yield { type: "error", message: (e as Error).message, source: "figma" };
    return;
  }
  for (const message of logs) yield { type: "log", message, source: `figma:${lib.fileKey}` };
  yield* importFigmaLibrary(deps, brand, lib);
}
