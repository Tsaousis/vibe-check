import { createHash } from "node:crypto";
import path from "node:path";
import type { AssetMeta, BrandId, RawSource } from "@/domain";
import { escapeTableCell, formatSourceTag } from "@/domain";
import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import { createBrandbookPdfConnector } from "@/connectors/brandbook-pdf";
import { brandbookPageId, createBrandbookWebConnector } from "@/connectors/brandbook-web";
import { getHttp, type HttpGet } from "@/connectors/http";
import type { BrandbookImportInput, OnboardEvent } from "./types";

/**
 * Brand-book import: brand-book Sources (a guidelines site and/or a PDF) -> RawSources -> Files.
 * Brand-book Sources are documented decisions, so every Rule is high Confidence and tagged
 * `[src: brandbook:<page>]`. Kept separate from the website onboarding agent so it can be
 * called from `onboard` (options.targets.brandbook) or on its own.
 */

export const BRANDBOOK_SOURCE = "onboarding:brandbook";
export const BRANDBOOK_AUTHOR = "brandbook-import";

const FILE_KEYS = ["identity/colors.md", "identity/typography.md", "identity/logo.md", "identity/imagery.md", "voice/tone.md", "voice/values.md"] as const;
type FileKey = (typeof FILE_KEYS)[number];

interface Cited {
  text: string;
  page: string;
}

export interface BrandbookExtraction {
  name: string;
  summary: string;
  oneLine: Cited;
  colors: { name: string; hex?: string; role: string; page: string }[];
  typefaces: { name: string; use: string; page: string }[];
  rules: (Cited & { file: FileKey })[];
}

const CITED = { type: "OBJECT", properties: { text: { type: "STRING" }, page: { type: "STRING" } }, required: ["text", "page"] };

const SCHEMA = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING", description: "Brand name as written in the brand book" },
    summary: { type: "STRING", description: "2-3 sentences: what the company does and how the brand presents itself" },
    oneLine: { ...CITED, description: "The brand in one line, from its own words (vision, mission or tagline)" },
    colors: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          hex: { type: "STRING", description: "#RRGGBB exactly as published; omit if the book gives none" },
          role: { type: "STRING", description: "How the book says to use it (primary, neutral, accent...)" },
          page: { type: "STRING" },
        },
        required: ["name", "role", "page"],
      },
    },
    typefaces: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, use: { type: "STRING" }, page: { type: "STRING" } },
        required: ["name", "use", "page"],
      },
    },
    rules: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { file: { type: "STRING", enum: [...FILE_KEYS] }, text: { type: "STRING" }, page: { type: "STRING" } },
        required: ["file", "text", "page"],
      },
    },
  },
  required: ["name", "summary", "oneLine", "colors", "typefaces", "rules"],
};

const SYSTEM = `You turn a company's published brand book into Rules for AI agents that create content.
A Rule is one short imperative sentence (e.g. "Use sentence case everywhere; only eyebrows are in capitals.").
Only state what the brand book actually says. Never invent colours, fonts or rules. Keep the book's own names and numbers.
Every Rule and every colour/typeface must cite the exact page id (from the PAGE headers) it comes from.
Sort each Rule into one file: identity/colors.md (palette use, balance, gradients), identity/typography.md (typefaces, scale, casing),
identity/logo.md (logo use, clear space, minimum size, don'ts), identity/imagery.md (illustration, photography, patterns, backgrounds),
voice/tone.md (how the brand writes and speaks, taglines, headline style), voice/values.md (vision, mission, beliefs, manifesto).
Aim for 4-10 Rules per file where the book has material; skip files it doesn't cover.`;

const MAX_PAGE_CHARS = 7000;
const MAX_ASSETS = 12;
const MAX_ASSET_BYTES = 800_000;
const IMAGE_CT = /^(image\/(svg\+xml|png|jpeg|webp|gif)|application\/pdf)$/;

export interface ImportBrandbookDeps {
  store: BrandStore;
  llm: Llm;
  http?: HttpGet;
  /** Date written into frontmatter `updated` (defaults to today). */
  today?: string;
}

/** Downloads a PDF given by URL; local files are read by the caller (CLI) and passed as bytes. */
async function loadPdfInput(target: string, http: HttpGet): Promise<{ name: string; data: Uint8Array }> {
  if (!/^https?:\/\//i.test(target)) throw new Error(`PDF must be an http(s) URL or uploaded bytes, got "${target}"`);
  const name = path.posix.basename(new URL(target).pathname);
  const res = await http(target);
  if (res.status >= 400) throw new Error(`PDF download failed (${res.status}): ${target}`);
  return { name, data: new Uint8Array(res.body) };
}

/** Models sometimes wrap JSON in a ```json fence even in JSON mode. */
export function stripJsonFences(raw: string): string {
  return raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

function pageIdFor(source: RawSource): string {
  return source.kind === "pdf" ? source.url : brandbookPageId(source.url);
}

/** Asset path from the URL's basename; a second URL with the same basename gets a short URL hash. */
export function assetPathFor(url: string, taken: Set<string> = new Set()): string {
  const pathname = url.startsWith("upload:") ? url.slice("upload:".length) : new URL(url).pathname;
  const base = path.posix.basename(pathname).replace(/[^A-Za-z0-9._-]/g, "-");
  const dir = /logo|logomark|wordmark|favicon/i.test(pathname) ? "assets/logo" : "assets/brandbook";
  let p = `${dir}/${base}`;
  if (taken.has(p)) {
    const ext = path.posix.extname(base);
    p = `${dir}/${base.slice(0, base.length - ext.length)}-${createHash("sha1").update(url).digest("hex").slice(0, 8)}${ext}`;
  }
  taken.add(p);
  return p;
}

export async function* importBrandbook(deps: ImportBrandbookDeps, brand: BrandId, input: BrandbookImportInput): AsyncGenerator<OnboardEvent> {
  const http = deps.http ?? getHttp();
  const sources: RawSource[] = [];
  const logs: string[] = [];
  const log = (m: string) => logs.push(m);

  if (input.url) {
    yield { type: "log", message: `Crawling brand book ${input.url}`, source: "brandbook" };
    sources.push(...(await createBrandbookWebConnector(() => http).fetch({ brand, target: input.url, options: { maxPages: input.maxPages } }, log)));
  }
  const pdf = typeof input.pdf === "string" ? await loadPdfInput(input.pdf, http) : input.pdf;
  if (pdf) {
    yield { type: "log", message: `Reading brand-book PDF ${pdf.name}`, source: "brandbook" };
    sources.push(...(await createBrandbookPdfConnector(() => http).fetch({ brand, target: pdf.name, options: { data: pdf.data, name: pdf.name } }, log)));
  }
  for (const message of logs.splice(0)) yield { type: "log", message, source: "brandbook" };
  const pages = sources.filter((s) => s.text.trim().length > 0);
  if (pages.length === 0) {
    yield { type: "error", message: "No readable brand-book pages found", source: "brandbook" };
    yield { type: "done", brand, files: [] };
    return;
  }

  // Assets: logos first, then other brand images; the PDF itself is kept as an Asset too.
  const assets: AssetMeta[] = [];
  const taken = new Set<string>();
  const candidates = [...new Map(sources.flatMap((s) => s.assets).map((a) => [a.url, a])).values()]
    .filter((a) => IMAGE_CT.test(a.contentType ?? ""))
    .sort((a, b) => Number(!/logo/i.test(a.url)) - Number(!/logo/i.test(b.url)) || Number(b.contentType === "image/svg+xml") - Number(a.contentType === "image/svg+xml"));
  for (const asset of candidates) {
    if (assets.length >= MAX_ASSETS) break;
    try {
      let data: Uint8Array;
      if (asset.url.startsWith("upload:")) {
        if (!pdf) continue;
        data = pdf.data;
      } else {
        const res = await http(asset.url, { maxBytes: MAX_ASSET_BYTES });
        if (res.status >= 400) continue;
        const served = res.contentType.split(";")[0].trim().toLowerCase();
        if (served !== asset.contentType) {
          yield { type: "error", message: `Asset ${asset.url} skipped: served as ${served || "unknown"}, expected ${asset.contentType}`, source: "brandbook" };
          continue;
        }
        data = res.body;
      }
      if (data.byteLength > MAX_ASSET_BYTES && asset.contentType !== "application/pdf") continue;
      const meta = await deps.store.writeAsset(brand, assetPathFor(asset.url, taken), data, {
        originalUrl: asset.url,
        contentType: asset.contentType,
      });
      assets.push(meta);
      yield { type: "asset", asset: meta };
    } catch (e) {
      yield { type: "error", message: `Asset ${asset.url} skipped: ${(e as Error).message}`, source: "brandbook" };
    }
  }

  yield { type: "log", message: `Reading ${pages.length} brand-book pages for Rules`, source: "brandbook" };
  const pageIds = pages.map(pageIdFor);
  const prompt = pages.map((p, i) => `=== PAGE ${pageIds[i]} ===\n${p.text.slice(0, MAX_PAGE_CHARS)}`).join("\n\n");
  let extraction: BrandbookExtraction;
  try {
    const raw = await deps.llm.generate({ tier: "pro", system: SYSTEM, prompt, json: true, responseSchema: SCHEMA, temperature: 0.1 });
    extraction = JSON.parse(stripJsonFences(raw)) as BrandbookExtraction;
  } catch (e) {
    yield { type: "error", message: `Brand-book extraction failed: ${(e as Error).message}`, source: "brandbook" };
    yield { type: "done", brand, files: [] };
    return;
  }

  const files = renderBrandbookFiles(cleanExtraction(extraction, pages, pageIds), assets, deps.today ?? new Date().toISOString().slice(0, 10));
  const written: string[] = [];
  for (const [filePath, content] of Object.entries(files)) {
    const current = await deps.store.readFile(brand, filePath);
    if (current?.content === content) continue;
    const v = await deps.store.writeFile({ brand, path: filePath, content, source: BRANDBOOK_SOURCE, author: BRANDBOOK_AUTHOR });
    written.push(filePath);
    yield { type: "file", path: filePath, version: v.version };
  }
  yield { type: "done", brand, files: written };
}

/** Drops anything the brand book doesn't back up: unknown pages and hex codes not in the text. */
export function cleanExtraction(x: BrandbookExtraction, pages: RawSource[], pageIds: string[]): BrandbookExtraction {
  const known = new Set(pageIds);
  const allText = pages.map((p) => p.text).join("\n").toLowerCase();
  const ok = (page: string) => known.has(page);
  return {
    ...x,
    oneLine: x.oneLine && ok(x.oneLine.page) ? x.oneLine : { text: x.oneLine?.text ?? "", page: "" },
    colors: (x.colors ?? [])
      .filter((c) => ok(c.page))
      .map((c) => {
        const hex = c.hex?.trim().toUpperCase();
        return { ...c, hex: hex && /^#([0-9A-F]{3}|[0-9A-F]{6})$/.test(hex) && allText.includes(hex.toLowerCase()) ? hex : undefined };
      }),
    typefaces: (x.typefaces ?? []).filter((t) => ok(t.page)),
    rules: (x.rules ?? []).filter((r) => ok(r.page) && (FILE_KEYS as readonly string[]).includes(r.file) && r.text.trim()),
  };
}

const HOW_TO_USE: Record<FileKey | "README.md", string> = {
  "README.md": "Start here. The five-minute brief for agents and new joiners, imported from the published brand book.",
  "identity/colors.md": "Use only these colours, in the roles given. Never introduce new hues.",
  "identity/typography.md": "Use these typefaces and rules for every text element in images, videos and slides.",
  "identity/logo.md": "Use the logo Assets as-is and follow every usage Rule below.",
  "identity/imagery.md": "Follow these Rules for illustrations, photos, patterns and backgrounds.",
  "voice/tone.md": "Apply to every sentence the Brand publishes.",
  "voice/values.md": "Use to decide what the Brand would and wouldn't say; it explains the why behind the voice.",
};

const TITLES: Record<FileKey, string> = {
  "identity/colors.md": "Colours",
  "identity/typography.md": "Typography",
  "identity/logo.md": "Logo",
  "identity/imagery.md": "Imagery",
  "voice/tone.md": "Tone of voice",
  "voice/values.md": "Values",
};

const tag = (page: string) => formatSourceTag({ kind: "brandbook", detail: page });

function frontmatter(key: FileKey | "README.md", today: string): string {
  return `---\nhow_to_use: ${JSON.stringify(HOW_TO_USE[key])}\nconfidence: high\nupdated: ${today}\n---\n\n`;
}

/** Renders the extraction as Brand home Files (deterministic, so re-imports only version real changes). */
export function renderBrandbookFiles(x: BrandbookExtraction, assets: AssetMeta[], today: string): Record<string, string> {
  const out: Record<string, string> = {};
  const rulesFor = (f: FileKey) => x.rules.filter((r) => r.file === f).map((r) => `- ${r.text.trim().replace(/\s+/g, " ")} ${tag(r.page)}`);

  for (const key of FILE_KEYS) {
    const body: string[] = [`# ${TITLES[key]}`, ""];
    if (key === "identity/colors.md" && x.colors.length) {
      body.push("| Name | Hex | Use |", "| --- | --- | --- |");
      for (const c of x.colors) body.push(`| ${escapeTableCell(c.name)} | ${c.hex ?? "—"} | ${escapeTableCell(c.role)} ${tag(c.page)} |`);
      body.push("");
    }
    if (key === "identity/typography.md" && x.typefaces.length) {
      for (const t of x.typefaces) body.push(`- **${t.name}**: ${t.use} ${tag(t.page)}`);
      body.push("");
    }
    if (key === "identity/logo.md") {
      const logos = assets.filter((a) => a.path.startsWith("assets/logo/") && a.contentType?.startsWith("image/"));
      for (const a of logos) body.push(`![${path.posix.basename(a.path, path.posix.extname(a.path))}](${a.path})`);
      if (logos.length) body.push("");
    }
    const rules = rulesFor(key);
    if (rules.length) body.push("## Rules", "", ...rules, "");
    if (body.length > 2) out[key] = frontmatter(key, today) + body.join("\n");
  }

  const readme = [`# ${x.name}`, "", x.summary.trim(), ""];
  if (x.oneLine.text) readme.push("## The Brand in one line", "", `${x.oneLine.text.trim()}${x.oneLine.page ? ` ${tag(x.oneLine.page)}` : ""}`, "");
  readme.push("## Where to look", "", ...Object.keys(out).map((p) => `- \`${p}\`: ${TITLES[p as FileKey].toLowerCase()}.`), "");
  const pdfs = assets.filter((a) => a.contentType === "application/pdf");
  if (pdfs.length) readme.push("## Brand book", "", ...pdfs.map((a) => `- \`${a.path}\``), "");
  readme.push("## Always", "", "- Before returning anything public, call `brand_police` and fix every issue.", "- Every Rule ends with its Source as `[src: kind:detail]`. Don't invent Rules without a Source.", "");
  out["README.md"] = frontmatter("README.md", today) + readme.join("\n");
  return out;
}
