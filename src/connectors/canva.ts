import type { RawSource } from "@/domain";
import { canvaTokenSource, type CanvaFetch, type CanvaTokenSource } from "./canva-auth";
import type { Connector, ConnectorInput, ConnectorLog } from "./types";

/**
 * Canva Connect API connector (https://www.canva.dev/docs/connect/). Reads the user's designs
 * (by id/URL or search), exports them as PNG, lists brand templates and uploaded images in folders.
 * The Connect API exposes no Brand Kit colours, fonts or logos, so none are read here.
 * Never interprets taste: returns a CanvaLibrary (structured) and RawSources.
 */

export const CANVA_API = "https://api.canva.com/rest";
export type { CanvaFetch } from "./canva-auth";

export interface CanvaOptions {
  /** Explicit access token; otherwise CANVA_TOKEN or the `npm run canva:auth` token file. */
  token?: string;
  tokenSource?: CanvaTokenSource;
  fetch?: CanvaFetch;
  /** Design ids or canva.com/design/... URLs to import; otherwise the user's designs (optionally searched). */
  designs?: string[];
  query?: string;
  /** Max designs listed when no ids are given. */
  limit?: number;
  /** Pages exported per design (first N). */
  maxPages?: number;
  /** Folder ids whose uploaded images are listed (needs folder:read). */
  folders?: string[];
  brandTemplates?: boolean;
  pollIntervalMs?: number;
  maxPolls?: number;
}

export interface CanvaThumbnail {
  url: string;
  width: number;
  height: number;
}

export interface CanvaDesign {
  id: string;
  title: string;
  /** Stable design URL (the API's edit/view URLs expire after 30 days). */
  url: string;
  designTypes: string[];
  pageCount?: number;
  createdAt?: number;
  updatedAt?: number;
  thumbnail?: CanvaThumbnail;
  /** PNG download URLs, one per exported page (valid 24 h). */
  exports: string[];
  exportError?: string;
}

export interface CanvaBrandTemplate {
  id: string;
  title: string;
  description?: string;
  viewUrl: string;
  createUrl: string;
  updatedAt?: number;
  thumbnail?: CanvaThumbnail;
}

export interface CanvaImage {
  id: string;
  name: string;
  tags: string[];
  folderId: string;
  updatedAt?: number;
  thumbnail?: CanvaThumbnail;
}

export interface CanvaLibrary {
  query?: string;
  designs: CanvaDesign[];
  brandTemplates: CanvaBrandTemplate[];
  images: CanvaImage[];
  /** Parts that could not be read (missing scope, plan without brand templates...) and were skipped. */
  skipped: string[];
}

/** Accepts a design id or a canva.com/design/<id>/... URL. The API's temporary /api/design/... links carry no id. */
export function parseCanvaDesignId(target: string): string {
  const t = target.trim();
  const m = t.match(/canva\.com\/design\/([A-Za-z0-9_-]{8,})/);
  if (m) return m[1];
  if (/^D[A-Za-z0-9_-]{8,}$/.test(t)) return t;
  throw new Error(`Not a Canva design URL or id: ${target}`);
}

export function canvaDesignUrl(id: string): string {
  return `https://www.canva.com/design/${id}/view`;
}

export class CanvaApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "CanvaApiError";
  }
}

class CanvaApi {
  constructor(
    private readonly tokens: CanvaTokenSource,
    private readonly fetchImpl: CanvaFetch,
  ) {}

  async request<T>(method: "GET" | "POST", path: string, body?: unknown, retried = false): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${await this.tokens.get()}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await this.fetchImpl(`${CANVA_API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 401 && !retried && this.tokens.refresh) {
      await this.tokens.refresh();
      return this.request(method, path, body, true);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new CanvaApiError(res.status, `Canva ${method} ${path.split("?")[0]} failed: ${res.status} ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }
}

type ApiThumb = { url: string; width: number; height: number } | undefined;
type ApiDesign = {
  id: string;
  title?: string;
  design_types?: string[];
  page_count?: number;
  created_at?: number;
  updated_at?: number;
  thumbnail?: ApiThumb;
};
type ApiBrandTemplate = {
  id: string;
  title: string;
  description?: string;
  view_url: string;
  create_url: string;
  updated_at?: number;
  thumbnail?: ApiThumb;
};
type ApiFolderItem =
  | { type: "image"; image: { id: string; name: string; tags?: string[]; updated_at?: number; thumbnail?: ApiThumb } }
  | { type: "design" | "folder" | "brand_template" };
type ApiExportJob = { job: { id: string; status: "in_progress" | "success" | "failed"; urls?: string[]; error?: { code: string; message: string } } };

function toDesign(d: ApiDesign): CanvaDesign {
  return {
    id: d.id,
    title: d.title?.trim() || d.id,
    url: canvaDesignUrl(d.id),
    designTypes: d.design_types ?? [],
    pageCount: d.page_count,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    thumbnail: d.thumbnail,
    exports: [],
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function exportPng(api: CanvaApi, d: CanvaDesign, o: CanvaOptions): Promise<string[]> {
  const pages = Array.from({ length: Math.max(1, Math.min(d.pageCount ?? 1, o.maxPages ?? 3)) }, (_, i) => i + 1);
  let { job } = await api.request<ApiExportJob>("POST", "/v1/exports", { design_id: d.id, format: { type: "png", pages } });
  for (let i = 0; job.status === "in_progress" && i < (o.maxPolls ?? 30); i++) {
    await sleep(o.pollIntervalMs ?? 500);
    ({ job } = await api.request<ApiExportJob>("GET", `/v1/exports/${encodeURIComponent(job.id)}`));
  }
  if (job.status === "success") return job.urls ?? [];
  if (job.status === "failed") throw new Error(`export failed: ${job.error?.code ?? "unknown"} ${job.error?.message ?? ""}`.trim());
  throw new Error("export still in progress after polling");
}

function skipMessage(e: unknown, hint: string): string {
  const status = e instanceof CanvaApiError ? e.status : undefined;
  return status === 403 ? `${hint} (403: ${(e as Error).message})` : (e as Error).message;
}

/** Reads designs (+ PNG exports), brand templates and folder images for one Canva user. */
export async function fetchCanvaLibrary(opts: CanvaOptions = {}, log: ConnectorLog = () => {}): Promise<CanvaLibrary> {
  const tokens = opts.tokenSource ?? (await canvaTokenSource({ token: opts.token, fetch: opts.fetch }));
  const api = new CanvaApi(tokens, opts.fetch ?? ((url, init) => fetch(url, init)));
  const skipped: string[] = [];

  let designs: CanvaDesign[];
  if (opts.designs?.length) {
    designs = [];
    for (const target of opts.designs) {
      const id = parseCanvaDesignId(target);
      log(`Canva: reading design ${id}`);
      designs.push(toDesign((await api.request<{ design: ApiDesign }>("GET", `/v1/designs/${encodeURIComponent(id)}`)).design));
    }
  } else {
    const q = new URLSearchParams();
    if (opts.query) q.set("query", opts.query);
    q.set("ownership", "any");
    q.set("sort_by", opts.query ? "relevance" : "modified_descending");
    q.set("limit", String(opts.limit ?? 6));
    log(opts.query ? `Canva: searching designs for "${opts.query}"` : "Canva: listing recent designs");
    const res = await api.request<{ items: ApiDesign[] }>("GET", `/v1/designs?${q}`);
    designs = res.items.map(toDesign);
  }
  log(`Canva: ${designs.length} designs`);

  for (const d of designs) {
    try {
      d.exports = await exportPng(api, d, opts);
      log(`Canva: exported "${d.title}" (${d.exports.length} PNG page${d.exports.length === 1 ? "" : "s"})`);
    } catch (e) {
      d.exportError = (e as Error).message;
      skipped.push(`export of "${d.title}" (${d.exportError})`);
    }
  }

  const brandTemplates: CanvaBrandTemplate[] = [];
  if (opts.brandTemplates !== false) {
    try {
      const q = new URLSearchParams();
      if (opts.query) q.set("query", opts.query);
      q.set("limit", "25");
      const res = await api.request<{ items: ApiBrandTemplate[] }>("GET", `/v1/brand-templates?${q}`);
      for (const t of res.items) {
        brandTemplates.push({ id: t.id, title: t.title, description: t.description || undefined, viewUrl: t.view_url, createUrl: t.create_url, updatedAt: t.updated_at, thumbnail: t.thumbnail });
      }
      log(`Canva: ${brandTemplates.length} brand templates`);
    } catch (e) {
      // Brand templates need a Canva plan with them (Pro, Teams, Enterprise) and brandtemplate:meta:read.
      skipped.push(`brand templates (${skipMessage(e, "needs a Canva plan with brand templates and the brandtemplate:meta:read scope")})`);
    }
  }

  const images: CanvaImage[] = [];
  for (const folderId of opts.folders ?? []) {
    try {
      const res = await api.request<{ items: ApiFolderItem[] }>("GET", `/v1/folders/${encodeURIComponent(folderId)}/items?item_types=image&limit=50`);
      for (const it of res.items) {
        if (it.type !== "image" || !("image" in it)) continue;
        const img = it.image;
        images.push({ id: img.id, name: img.name, tags: img.tags ?? [], folderId, updatedAt: img.updated_at, thumbnail: img.thumbnail });
      }
      log(`Canva: folder ${folderId}: ${images.filter((i) => i.folderId === folderId).length} images`);
    } catch (e) {
      skipped.push(`folder ${folderId} (${skipMessage(e, "needs the folder:read scope")})`);
    }
  }

  return { query: opts.query, designs, brandTemplates, images, skipped };
}

/** Human label for Canva's design_types (doc, presentation, ..., custom). */
export function describeDesign(d: CanvaDesign): string {
  const kind = d.designTypes.filter((t) => t !== "unknown").map((t) => t.replace(/_/g, " ")).join(", ") || "design";
  const pages = d.pageCount ? `, ${d.pageCount} page${d.pageCount === 1 ? "" : "s"}` : "";
  const size = d.thumbnail ? `, ${d.thumbnail.width >= d.thumbnail.height * 1.15 ? "landscape" : d.thumbnail.height >= d.thumbnail.width * 1.15 ? "portrait" : "square"}` : "";
  return `${kind}${size}${pages}`;
}

export function canvaRawSources(brand: string, lib: CanvaLibrary, fetchedAt = new Date().toISOString()): RawSource[] {
  const base = { brand, kind: "canva" as const, fetched_at: fetchedAt };
  const out: RawSource[] = lib.designs.map((d) => ({
    ...base,
    url: d.url,
    text: `Canva design "${d.title}" (${describeDesign(d)})${d.exportError ? `; export failed: ${d.exportError}` : ""}`,
    assets: d.exports.map((url, i) => ({ url, contentType: "image/png", alt: `${d.title}, page ${i + 1}` })),
  }));
  if (lib.brandTemplates.length) {
    out.push({
      ...base,
      url: "https://www.canva.com/brand-templates",
      text: ["Canva brand templates:", ...lib.brandTemplates.map((t) => `- ${t.title}${t.description ? `: ${t.description}` : ""} (${t.viewUrl})`)].join("\n"),
      assets: lib.brandTemplates.flatMap((t) => (t.thumbnail ? [{ url: t.thumbnail.url, alt: `${t.title} (brand template thumbnail)` }] : [])),
    });
  }
  if (lib.images.length) {
    out.push({
      ...base,
      url: "https://www.canva.com/folder/uploads",
      text: ["Canva uploaded images:", ...lib.images.map((i) => `- ${i.name}${i.tags.length ? ` (tags: ${i.tags.join(", ")})` : ""}`)].join("\n"),
      assets: lib.images.flatMap((i) => (i.thumbnail ? [{ url: i.thumbnail.url, alt: i.name }] : [])),
    });
  }
  return out;
}

export const canvaConnector: Connector = {
  id: "canva",
  kind: "canva",
  label: "Canva",
  available: true,
  /** target: a design URL/id, or free text to search designs ("" lists recent designs). */
  async fetch(input: ConnectorInput, log?: ConnectorLog) {
    const opts = { ...((input.options ?? {}) as CanvaOptions), ...canvaTargetOptions(input.target) };
    return canvaRawSources(input.brand, await fetchCanvaLibrary(opts, log));
  },
};

/** Onboarding/connector target -> options: design URLs/ids (comma or space separated) or a search query. */
export function canvaTargetOptions(target: string | undefined): Pick<CanvaOptions, "designs" | "query"> {
  const t = (target ?? "").trim();
  if (!t) return {};
  const parts = t.split(/[\s,]+/).filter(Boolean);
  try {
    return { designs: parts.map(parseCanvaDesignId) };
  } catch {
    return { query: t };
  }
}
