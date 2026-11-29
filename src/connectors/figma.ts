import type { RawAsset, RawSource } from "@/domain";
import { figmaToken } from "@/lib/env";
import { assertPublicHttpUrl } from "@/lib/safe-fetch";
import type { Connector, ConnectorInput, ConnectorLog } from "./types";

/**
 * Figma REST connector (personal access token). Reads a file's colour and text styles,
 * local variables and logo frames. Never interprets taste: it returns a FigmaLibrary
 * (structured) and RawSources (text + Assets to download).
 */

export const FIGMA_API = "https://api.figma.com";

const FIGMA_IMAGE_HOST_RE = /^(?:(?:[a-z0-9-]+\.)*figma\.com|figma-[a-z0-9-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com)$/;

/** Restricts Figma image export URLs to HTTPS on Figma's own domains or S3 render buckets. */
export function assertFigmaImageUrl(raw: string): URL {
  const url = assertPublicHttpUrl(raw);
  if (url.protocol !== "https:") throw new Error(`Blocked non-HTTPS Figma asset URL: ${raw}`);
  const host = url.hostname.toLowerCase();
  if (!FIGMA_IMAGE_HOST_RE.test(host)) {
    throw new Error(`Blocked unexpected Figma asset host: ${host}`);
  }
  return url;
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>;

export interface FigmaOptions {
  token?: string;
  fetch?: FetchLike;
  /** Explicit node ids to export as logos; otherwise frames named like /logo|wordmark|logomark|brandmark/. */
  logoNodeIds?: string[];
  /** Export format for logo frames. */
  logoFormat?: "svg" | "png";
  maxLogos?: number;
}

export interface FigmaColorStyle {
  name: string;
  nodeId: string;
  hex: string;
  opacity: number;
  description?: string;
}

export interface FigmaTextStyle {
  name: string;
  nodeId: string;
  fontFamily: string;
  fontWeight?: number;
  fontSize?: number;
  lineHeightPx?: number;
  letterSpacing?: number;
  textCase?: string;
  description?: string;
}

export interface FigmaVariable {
  name: string;
  collection: string;
  type: "COLOR" | "FLOAT" | "STRING" | "BOOLEAN";
  /** Value in the collection's default mode; colours as hex. Aliases resolved by name ("{Brand/Forest}"). */
  value: string;
}

export interface FigmaLogo {
  name: string;
  nodeId: string;
  /** Temporary Figma render URL (valid ~30 days). */
  url: string;
  format: "svg" | "png";
}

export interface FigmaLibrary {
  fileKey: string;
  fileName: string;
  fileUrl: string;
  lastModified?: string;
  colors: FigmaColorStyle[];
  texts: FigmaTextStyle[];
  variables: FigmaVariable[];
  logos: FigmaLogo[];
  /** Parts that could not be read (e.g. variables need an Enterprise plan) and were skipped. */
  skipped: string[];
}

const LOGO_RE = /\b(logo|logos|wordmark|logomark|logotype|brandmark|lockup)\b/i;
/** Definitions only: instances are uses of a logo inside layouts, not the logo itself. */
const LOGO_TYPES = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "GROUP", "VECTOR", "BOOLEAN_OPERATION"]);
/** How deep below a page to look for logo frames (page > section > frame > logo). */
/** Levels below a page searched for logos; the file is fetched with depth = this + 1 (document > page > ...). */
const LOGO_MAX_DEPTH = 3;

/** Accepts a file key or any figma.com file/design URL (including branch URLs). */
export function parseFigmaFileKey(target: string): string {
  const t = target.trim();
  const m = t.match(/figma\.com\/(?:file|design|proto|board)\/([A-Za-z0-9]+)/);
  if (m) return t.match(/\/branch\/([A-Za-z0-9]+)/)?.[1] ?? m[1];
  if (/^[A-Za-z0-9]{10,}$/.test(t)) return t;
  throw new Error(`Not a Figma file URL or key: ${target}`);
}

export function figmaFileUrl(fileKey: string): string {
  return `https://www.figma.com/design/${fileKey}`;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export function rgbaToHex(c: Rgba): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}

type FigmaNode = {
  id: string;
  name: string;
  type: string;
  children?: FigmaNode[];
  fills?: { type: string; visible?: boolean; color?: Rgba; opacity?: number }[];
  style?: Record<string, unknown>;
};

class FigmaApi {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: FetchLike,
  ) {}

  async get<T>(path: string): Promise<T> {
    const url = new URL(path, FIGMA_API);
    if (url.origin !== FIGMA_API) {
      throw new Error(`Blocked non-Figma API URL: ${url.toString()}`);
    }
    const res = await this.fetchImpl(url.toString(), { headers: { "X-Figma-Token": this.token } });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new FigmaApiError(res.status, `Figma ${path.split("?")[0]} failed: ${res.status} ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }
}

export class FigmaApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FigmaApiError";
  }
}

function findLogoNodes(root: FigmaNode, max: number): FigmaNode[] {
  const out: FigmaNode[] = [];
  const walk = (n: FigmaNode, depth: number) => {
    if (out.length >= max) return;
    if (LOGO_TYPES.has(n.type) && LOGO_RE.test(n.name)) {
      out.push(n);
      return;
    }
    if (depth >= LOGO_MAX_DEPTH) return;
    for (const c of n.children ?? []) walk(c, n.type === "DOCUMENT" ? 0 : depth + 1);
  };
  walk(root, 0);
  return out;
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Reads styles, variables and logo frames of one Figma file. */
export async function fetchFigmaLibrary(target: string, opts: FigmaOptions = {}, log: ConnectorLog = () => {}): Promise<FigmaLibrary> {
  const token = opts.token ?? figmaToken();
  if (!token) throw new Error("FIGMA_TOKEN is not set (Figma personal access token)");
  const api = new FigmaApi(token, opts.fetch ?? ((url, init) => fetch(url, { ...init, redirect: "error" })));
  const fileKey = parseFigmaFileKey(target);
  const skipped: string[] = [];

  log(`Figma: reading file ${fileKey}`);
  const file = await api.get<{
    name: string;
    lastModified?: string;
    document: FigmaNode;
    styles?: Record<string, { name: string; styleType: string; description?: string }>;
  }>(`/v1/files/${fileKey}?depth=${LOGO_MAX_DEPTH + 1}`);

  // Styles defined in or used by the file, plus published library styles.
  const styles = new Map<string, { name: string; styleType: string; description?: string }>();
  for (const [nodeId, s] of Object.entries(file.styles ?? {})) styles.set(nodeId, s);
  try {
    const published = await api.get<{ meta?: { styles?: { node_id: string; name: string; style_type: string; description?: string }[] } }>(
      `/v1/files/${fileKey}/styles`,
    );
    for (const s of published.meta?.styles ?? []) {
      if (!styles.has(s.node_id)) styles.set(s.node_id, { name: s.name, styleType: s.style_type, description: s.description });
    }
  } catch (e) {
    skipped.push(`published styles (${(e as Error).message})`);
  }

  const wanted = [...styles].filter(([, s]) => s.styleType === "FILL" || s.styleType === "TEXT");
  const colors: FigmaColorStyle[] = [];
  const texts: FigmaTextStyle[] = [];
  for (const ids of chunk(wanted.map(([id]) => id), 100)) {
    if (!ids.length) break;
    const res = await api.get<{ nodes: Record<string, { document: FigmaNode } | null> }>(
      `/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(ids.join(","))}`,
    );
    for (const id of ids) {
      const node = res.nodes[id]?.document;
      const meta = styles.get(id)!;
      if (!node) continue;
      const description = meta.description || undefined;
      if (meta.styleType === "FILL") {
        const fill = node.fills?.find((f) => f.type === "SOLID" && f.visible !== false && f.color);
        if (!fill?.color) continue;
        colors.push({ name: meta.name, nodeId: id, hex: rgbaToHex(fill.color), opacity: fill.opacity ?? fill.color.a ?? 1, description });
      } else if (node.style) {
        const st = node.style as Record<string, string | number | undefined>;
        texts.push({
          name: meta.name,
          nodeId: id,
          fontFamily: String(st.fontFamily ?? ""),
          fontWeight: st.fontWeight as number | undefined,
          fontSize: st.fontSize as number | undefined,
          lineHeightPx: st.lineHeightPx as number | undefined,
          letterSpacing: st.letterSpacing as number | undefined,
          textCase: st.textCase as string | undefined,
          description,
        });
      }
    }
  }
  log(`Figma: ${colors.length} colour styles, ${texts.length} text styles`);

  const variables: FigmaVariable[] = [];
  try {
    const res = await api.get<{
      meta: {
        variables: Record<string, { id: string; name: string; resolvedType: FigmaVariable["type"]; variableCollectionId: string; valuesByMode: Record<string, unknown>; remote?: boolean; hiddenFromPublishing?: boolean }>;
        variableCollections: Record<string, { id: string; name: string; defaultModeId: string }>;
      };
    }>(`/v1/files/${fileKey}/variables/local`);
    const { variables: vars, variableCollections: cols } = res.meta;
    const fmt = (v: unknown): string => {
      if (v && typeof v === "object" && (v as { type?: string }).type === "VARIABLE_ALIAS") {
        const target = vars[(v as { id: string }).id];
        return target ? `{${target.name}}` : "{alias}";
      }
      if (v && typeof v === "object" && "r" in v) return rgbaToHex(v as Rgba);
      return String(v);
    };
    for (const v of Object.values(vars)) {
      if (v.remote) continue;
      const col = cols[v.variableCollectionId];
      const mode = col?.defaultModeId ?? Object.keys(v.valuesByMode)[0];
      variables.push({ name: v.name, collection: col?.name ?? "", type: v.resolvedType, value: fmt(v.valuesByMode[mode]) });
    }
    log(`Figma: ${variables.length} variables`);
  } catch (e) {
    // The variables API needs an Enterprise plan (403 otherwise); log and skip, never bypass.
    skipped.push(`variables (${(e as Error).message})`);
    log(`Figma: variables skipped (${e instanceof FigmaApiError ? e.status : "error"})`);
  }

  const format: "svg" | "png" = opts.logoFormat === "png" ? "png" : "svg";
  const logoNodes: { id: string; name: string }[] = opts.logoNodeIds?.length
    ? opts.logoNodeIds.map((id) => ({ id, name: id }))
    : findLogoNodes(file.document, opts.maxLogos ?? 8);
  const logos: FigmaLogo[] = [];
  if (logoNodes.length) {
    const res = await api.get<{ err: string | null; images: Record<string, string | null> }>(
      `/v1/images/${fileKey}?ids=${encodeURIComponent(logoNodes.map((n) => n.id).join(","))}&format=${format}`,
    );
    for (const n of logoNodes) {
      const url = res.images?.[n.id];
      if (!url) continue;
      try {
        logos.push({ name: n.name, nodeId: n.id, url: assertFigmaImageUrl(url).toString(), format });
      } catch (e) {
        skipped.push(`logo "${n.name}" (${(e as Error).message})`);
      }
    }
  }
  log(`Figma: ${logos.length} logo frames to export`);

  return { fileKey, fileName: file.name, fileUrl: figmaFileUrl(fileKey), lastModified: file.lastModified, colors, texts, variables, logos, skipped };
}

/** Source tag detail for a Rule from Figma: `<fileKey>/<style name>`. */
export function figmaSourceDetail(fileKey: string, name: string): string {
  return `${fileKey}/${name.replace(/[\[\]\n]/g, " ").trim()}`;
}

export function describeTextStyle(t: FigmaTextStyle): string {
  const parts = [t.fontFamily];
  if (t.fontWeight) parts.push(String(t.fontWeight));
  if (t.fontSize) parts.push(`${t.fontSize}px`);
  if (t.lineHeightPx) parts.push(`line height ${Math.round(t.lineHeightPx * 10) / 10}px`);
  if (t.letterSpacing) parts.push(`letter spacing ${Math.round(t.letterSpacing * 100) / 100}px`);
  if (t.textCase && t.textCase !== "ORIGINAL") parts.push(t.textCase.toLowerCase().replace(/_/g, " "));
  return parts.join(", ");
}

/** The library as RawSources: one per kind of material, each pointing at the file. */
export function figmaRawSources(brand: string, lib: FigmaLibrary, fetchedAt = new Date().toISOString()): RawSource[] {
  const base = { brand, kind: "figma" as const, fetched_at: fetchedAt };
  const out: RawSource[] = [];
  if (lib.colors.length) {
    out.push({
      ...base,
      url: `${lib.fileUrl}#colour-styles`,
      text: [`Figma colour styles in "${lib.fileName}":`, ...lib.colors.map((c) => `- ${c.name}: ${c.hex}${c.opacity < 1 ? ` (${Math.round(c.opacity * 100)}% opacity)` : ""}${c.description ? ` (${c.description})` : ""}`)].join("\n"),
      assets: [],
    });
  }
  if (lib.texts.length) {
    out.push({
      ...base,
      url: `${lib.fileUrl}#text-styles`,
      text: [`Figma text styles in "${lib.fileName}":`, ...lib.texts.map((t) => `- ${t.name}: ${describeTextStyle(t)}${t.description ? ` (${t.description})` : ""}`)].join("\n"),
      assets: [],
    });
  }
  if (lib.variables.length) {
    out.push({
      ...base,
      url: `${lib.fileUrl}#variables`,
      text: [`Figma variables in "${lib.fileName}":`, ...lib.variables.map((v) => `- ${v.collection ? `${v.collection}/` : ""}${v.name} (${v.type.toLowerCase()}): ${v.value}`)].join("\n"),
      assets: [],
    });
  }
  if (lib.logos.length) {
    out.push({
      ...base,
      url: `${lib.fileUrl}#logos`,
      text: [`Figma logo frames in "${lib.fileName}":`, ...lib.logos.map((l) => `- ${l.name} (node ${l.nodeId})`)].join("\n"),
      assets: lib.logos.map<RawAsset>((l) => ({ url: l.url, contentType: l.format === "svg" ? "image/svg+xml" : "image/png", alt: l.name })),
    });
  }
  return out;
}

export const figmaConnector: Connector = {
  id: "figma",
  kind: "figma",
  label: "Figma",
  available: true,
  async fetch(input: ConnectorInput, log?: ConnectorLog) {
    const lib = await fetchFigmaLibrary(input.target, (input.options ?? {}) as FigmaOptions, log);
    return figmaRawSources(input.brand, lib);
  },
};
