import type { RawAsset, RawSource } from "@/domain";
import { notionToken } from "@/lib/env";
import type { Connector, ConnectorInput, ConnectorLog } from "./types";

/**
 * Notion REST connector. NOTION_TOKEN is either a personal access token (acts as the user, reads
 * whatever the user can see) or an internal connection token (reads pages shared with the
 * connection); both are sent as `Authorization: Bearer`. Reads pages and databases, walks their child blocks (paginated, bounded depth and size) and turns them
 * into Markdown. Never interprets taste: it returns a NotionWorkspace (structured) and RawSources.
 */

export const NOTION_API = "https://api.notion.com";
/** Pinned API version (https://developers.notion.com/reference/versioning); databases are read through data sources. */
export const NOTION_VERSION = "2026-03-11";

export type NotionFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

export interface NotionOptions {
  token?: string;
  fetch?: NotionFetch;
  /** Pages read in total (targets, child pages and database rows). */
  maxPages?: number;
  /** Levels of nested blocks read below a page (toggles, list children, columns). */
  maxDepth?: number;
  /** Blocks read per page; the rest of the page is skipped and the page marked truncated. */
  maxBlocksPerPage?: number;
  /** Rows read per database. */
  maxRowsPerDatabase?: number;
  /** How many levels of child pages below a target are followed (0 = targets only). */
  maxChildPageDepth?: number;
  /** Waits between retries on 429/5xx; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface NotionNode {
  /** Notion block type (paragraph, heading_2, bulleted_list_item, to_do, table_row...). */
  type: string;
  /** Inline Markdown of the block's rich text (or caption / title). */
  text: string;
  checked?: boolean;
  language?: string;
  url?: string;
  /** Table rows: one inline-Markdown string per cell. */
  cells?: string[];
  /** Tables: whether the first row is a header. */
  header?: boolean;
  children: NotionNode[];
}

export interface NotionPage {
  id: string;
  url: string;
  title: string;
  /** Set when the page is a row of a database. */
  database?: { id: string; title: string; url: string };
  /** Non-title properties as plain text (database columns). */
  properties: { name: string; value: string }[];
  nodes: NotionNode[];
  lastEdited?: string;
  /** True when the block limit cut the page short. */
  truncated: boolean;
}

export interface NotionDatabase {
  id: string;
  url: string;
  title: string;
  rows: number;
  truncated: boolean;
}

export interface NotionWorkspace {
  pages: NotionPage[];
  databases: NotionDatabase[];
  /** Targets or parts that could not be read (not shared, limits reached...) and were skipped. */
  skipped: string[];
}

const DEFAULTS = { maxPages: 25, maxDepth: 3, maxBlocksPerPage: 400, maxRowsPerDatabase: 25, maxChildPageDepth: 1 };
const MAX_RETRIES = 3;
const SHARE_HINT = "check the token's user can open it, or for an internal connection share it via ••• > Connections";

export class NotionApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "NotionApiError";
  }
}

/** UUID with dashes, lower case. */
function toUuid(hex: string): string {
  const h = hex.replace(/-/g, "").toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const ID_RE = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NotionTarget {
  id: string;
  /** `?v=` in a URL means a database view; `?p=` a page opened from a database. */
  hint: "page" | "database" | "auto";
}

/** Accepts a page/database id (with or without dashes) or a notion.so / notion.site / notion.com URL. */
export function parseNotionTarget(target: string): NotionTarget {
  const t = target.trim();
  if (ID_RE.test(t)) return { id: toUuid(t), hint: "auto" };
  let u: URL | null = null;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {}
  if (u && /(^|\.)notion\.(so|site|com)$/i.test(u.hostname)) {
    const p = u.searchParams.get("p");
    if (p && /^[0-9a-f]{32}$/i.test(p.replace(/-/g, ""))) return { id: toUuid(p), hint: "page" };
    // Path segments end with the id: "/workspace/Brand-voice-<32 hex>" or "/<32 hex>" (or a dashed UUID).
    for (const seg of u.pathname.split("/").filter(Boolean).reverse()) {
      const id = ID_RE.test(seg) ? seg : seg.match(/(?:^|-)([0-9a-f]{32})$/i)?.[1];
      if (id) return { id: toUuid(id), hint: u.searchParams.has("v") ? "database" : "auto" };
    }
  }
  throw new Error(`Not a Notion page or database URL/ID: ${target}`);
}

export function notionPageUrl(id: string): string {
  return `https://www.notion.so/${id.replace(/-/g, "")}`;
}

type RichText = {
  type?: string;
  plain_text?: string;
  href?: string | null;
  annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; code?: boolean };
};

/** Notion rich text to inline Markdown (bold, italic, strikethrough, code, links). */
export function richTextToMarkdown(rt: RichText[] | undefined): string {
  return (rt ?? [])
    .map((r) => {
      const raw = r.plain_text ?? "";
      if (!raw) return "";
      if (r.type === "equation") return `$${raw}$`;
      const [, lead, core, trail] = raw.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      if (!core) return raw;
      let s = core;
      const a = r.annotations ?? {};
      if (a.code) s = `\`${s}\``;
      if (a.bold) s = `**${s}**`;
      if (a.italic) s = `_${s}_`;
      if (a.strikethrough) s = `~~${s}~~`;
      if (r.href) s = `[${s}](${r.href})`;
      return lead + s + trail;
    })
    .join("");
}

function plainText(rt: RichText[] | undefined): string {
  return (rt ?? []).map((r) => r.plain_text ?? "").join("");
}

type NotionProperty = { type: string; [key: string]: unknown };

/** One property value as plain text; empty when unset or not representable. */
export function propertyText(p: NotionProperty): string {
  const v = p[p.type] as unknown;
  if (v == null) return "";
  switch (p.type) {
    case "title":
    case "rich_text":
      return plainText(v as RichText[]).trim();
    case "select":
    case "status":
      return (v as { name?: string }).name ?? "";
    case "multi_select":
      return (v as { name: string }[]).map((o) => o.name).join(", ");
    case "date": {
      const d = v as { start?: string; end?: string | null };
      return d.start ? (d.end ? `${d.start} to ${d.end}` : d.start) : "";
    }
    case "number":
    case "url":
    case "email":
    case "phone_number":
      return String(v);
    case "checkbox":
      return v ? "Yes" : "No";
    case "people":
      return (v as { name?: string }[]).map((o) => o.name ?? "").filter(Boolean).join(", ");
    case "files":
      return (v as { name?: string }[]).map((o) => o.name ?? "").filter(Boolean).join(", ");
    case "formula": {
      const f = v as { type: string; [k: string]: unknown };
      const out = f[f.type];
      return out == null ? "" : typeof out === "object" ? ((out as { start?: string }).start ?? "") : String(out);
    }
    default:
      return "";
  }
}

type NotionBlock = { id: string; type: string; has_children?: boolean; in_trash?: boolean; [key: string]: unknown };
type PageObject = {
  object: "page";
  id: string;
  url?: string;
  in_trash?: boolean;
  last_edited_time?: string;
  properties?: Record<string, NotionProperty>;
};
type List<T> = { results: T[]; has_more?: boolean; next_cursor?: string | null };

function pageTitle(page: PageObject): string {
  const title = Object.values(page.properties ?? {}).find((p) => p.type === "title");
  return (title ? propertyText(title) : "") || "Untitled";
}

function fileUrl(f: unknown): string | undefined {
  const o = f as { type?: string; external?: { url?: string }; file?: { url?: string } } | undefined;
  return o?.external?.url ?? o?.file?.url;
}

/** One block to a node (children are filled in by the walker). */
export function blockToNode(block: NotionBlock): NotionNode {
  const data = (block[block.type] ?? {}) as Record<string, unknown>;
  const node: NotionNode = { type: block.type, text: richTextToMarkdown(data.rich_text as RichText[] | undefined), children: [] };
  switch (block.type) {
    case "to_do":
      node.checked = Boolean(data.checked);
      break;
    case "code":
      node.text = plainText(data.rich_text as RichText[]);
      node.language = (data.language as string) || "";
      break;
    case "callout": {
      const icon = data.icon as { type?: string; emoji?: string } | undefined;
      if (icon?.emoji) node.text = `${icon.emoji} ${node.text}`;
      break;
    }
    case "equation":
      node.text = (data.expression as string) ?? "";
      break;
    case "image":
    case "video":
    case "file":
    case "pdf":
    case "audio":
      node.url = fileUrl(data);
      node.text = richTextToMarkdown(data.caption as RichText[]) || (data.name as string) || "";
      break;
    case "bookmark":
    case "embed":
    case "link_preview":
      node.url = data.url as string;
      node.text = richTextToMarkdown(data.caption as RichText[]);
      break;
    case "child_page":
    case "child_database":
      node.text = (data.title as string) || "Untitled";
      node.url = notionPageUrl(block.id);
      break;
    case "table":
      node.header = Boolean(data.has_column_header);
      break;
    case "table_row":
      node.cells = ((data.cells as RichText[][]) ?? []).map((c) => richTextToMarkdown(c));
      break;
  }
  return node;
}

const LIST_TYPES = new Set(["bulleted_list_item", "numbered_list_item", "to_do", "toggle"]);
const SKIP_TYPES = new Set(["unsupported", "breadcrumb", "table_of_contents", "link_to_page", "template"]);

function oneLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, " ").trim();
}

function escapeCell(s: string): string {
  return oneLine(s).replace(/\|/g, "\\|");
}

/** Nodes to Markdown; list children are indented, container children (columns, synced blocks) inlined. */
export function nodesToMarkdown(nodes: NotionNode[], indent = ""): string {
  const out: string[] = [];
  /** Whether each entry of `out` is a list item (or a list item's children), so lists stay tight. */
  const listy: boolean[] = [];
  let inList = false;
  const add = (block: string) => {
    out.push(block);
    listy.push(inList);
  };
  const push = (block: string) => add(block.split("\n").map((l) => (l ? indent + l : l)).join("\n"));
  for (const n of nodes) {
    if (SKIP_TYPES.has(n.type)) continue;
    inList = LIST_TYPES.has(n.type);
    const sub = (childIndent: string) => (n.children.length ? `\n${nodesToMarkdown(n.children, childIndent)}` : "");
    switch (n.type) {
      case "heading_1":
      case "heading_2":
      case "heading_3":
        push(`${"#".repeat(Number(n.type.slice(-1)))} ${oneLine(n.text)}`);
        if (n.children.length) add(nodesToMarkdown(n.children, indent));
        break;
      case "bulleted_list_item":
      case "toggle":
        push(`- ${oneLine(n.text)}`);
        if (n.children.length) add(nodesToMarkdown(n.children, `${indent}  `));
        break;
      case "numbered_list_item":
        push(`1. ${oneLine(n.text)}`);
        if (n.children.length) add(nodesToMarkdown(n.children, `${indent}   `));
        break;
      case "to_do":
        push(`- [${n.checked ? "x" : " "}] ${oneLine(n.text)}`);
        if (n.children.length) add(nodesToMarkdown(n.children, `${indent}  `));
        break;
      case "quote":
      case "callout":
        push(n.text.split("\n").map((l) => `> ${l}`).join("\n") + sub(""));
        break;
      case "code":
        push(`\`\`\`${n.language ?? ""}\n${n.text}\n\`\`\``);
        break;
      case "equation":
        push(`$$${n.text}$$`);
        break;
      case "divider":
        push("---");
        break;
      case "image":
        if (n.url) push(`![${oneLine(n.text)}](${n.url})`);
        break;
      case "video":
      case "file":
      case "pdf":
      case "audio":
      case "bookmark":
      case "embed":
      case "link_preview":
        if (n.url) push(`[${oneLine(n.text) || n.url}](${n.url})`);
        break;
      case "child_page":
      case "child_database":
        push(`[${oneLine(n.text)}](${n.url})`);
        break;
      case "table": {
        const rows = n.children.filter((c) => c.cells);
        if (!rows.length) break;
        const width = Math.max(...rows.map((r) => r.cells!.length));
        const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => escapeCell(cells[i] ?? "")).join(" | ")} |`;
        const [head, ...body] = n.header ? rows : [{ cells: Array.from({ length: width }, () => "") } as NotionNode, ...rows];
        push([line(head.cells!), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...body.map((r) => line(r.cells!))].join("\n"));
        break;
      }
      default:
        if (n.text.trim()) push(n.text);
        if (n.children.length) add(nodesToMarkdown(n.children, indent));
    }
  }
  // Consecutive list items stay together; everything else is separated by a blank line.
  return out.reduce((acc, block, i) => (i === 0 ? block : `${acc}${listy[i] && listy[i - 1] ? "\n" : "\n\n"}${block}`), "");
}

class NotionApi {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: NotionFetch,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchImpl(`${NOTION_API}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.token}`,
          "notion-version": NOTION_VERSION,
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (res.ok) return (await res.json()) as T;
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        const after = Number(res.headers.get("retry-after"));
        await res.body?.cancel();
        await this.sleep(Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * (attempt + 1), 10_000));
        continue;
      }
      const text = await res.text().catch(() => "");
      let code = "";
      let message = text.slice(0, 200);
      try {
        const j = JSON.parse(text) as { code?: string; message?: string };
        code = j.code ?? "";
        message = j.message ?? message;
      } catch {}
      throw new NotionApiError(res.status, code, `Notion ${method} ${path.split("?")[0]} failed: ${res.status}${code ? ` ${code}` : ""}: ${message}`);
    }
  }
}

/** Reads the given pages and databases (plus child pages and rows, within the limits). */
export async function fetchNotionWorkspace(targets: string[], opts: NotionOptions = {}, log: ConnectorLog = () => {}): Promise<NotionWorkspace> {
  const token = opts.token ?? notionToken();
  if (!token) throw new Error("NOTION_TOKEN is not set (Notion personal access token or internal connection token)");
  if (!targets.length) throw new Error("No Notion page or database URL given");
  const limits = { ...DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => typeof v === "number")) } as typeof DEFAULTS;
  const api = new NotionApi(token, opts.fetch ?? ((url, init) => fetch(url, init)), opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))));
  const parsed = targets.map(parseNotionTarget);

  const ws: NotionWorkspace = { pages: [], databases: [], skipped: [] };
  const seen = new Set<string>();
  type Job = { id: string; hint: NotionTarget["hint"]; depth: number; label: string };
  const queue: Job[] = parsed.map((t, i) => ({ ...t, depth: 0, label: targets[i].trim() }));
  const budgetLeft = () => limits.maxPages - ws.pages.length;

  const readBlocks = async (blockId: string, depth: number, page: { count: number; truncated: boolean; children: Job[]; pageDepth: number }): Promise<NotionNode[]> => {
    const nodes: NotionNode[] = [];
    let cursor: string | null | undefined;
    do {
      const list = await api.request<List<NotionBlock>>("GET", `/v1/blocks/${blockId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
      for (const block of list.results) {
        if (block.in_trash) continue;
        if (page.count >= limits.maxBlocksPerPage) {
          page.truncated = true;
          return nodes;
        }
        page.count++;
        const node = blockToNode(block);
        if (block.type === "child_page" || block.type === "child_database") {
          if (page.pageDepth < limits.maxChildPageDepth) {
            page.children.push({ id: block.id, hint: block.type === "child_page" ? "page" : "database", depth: page.pageDepth + 1, label: node.text });
          }
        } else if (block.has_children) {
          const synced = block.type === "synced_block" ? (block[block.type] as { synced_from?: { block_id?: string } | null })?.synced_from?.block_id : undefined;
          if (depth + 1 < limits.maxDepth) node.children = await readBlocks(synced ?? block.id, depth + 1, page);
          else page.truncated = true;
        }
        nodes.push(node);
      }
      cursor = list.has_more ? list.next_cursor : null;
    } while (cursor);
    return nodes;
  };

  const readPage = async (obj: PageObject, depth: number, database?: NotionPage["database"]): Promise<Job[]> => {
    const state = { count: 0, truncated: false, children: [] as Job[], pageDepth: depth };
    const nodes = await readBlocks(obj.id, 0, state);
    const title = pageTitle(obj);
    const properties = Object.entries(obj.properties ?? {})
      .filter(([, p]) => p.type !== "title")
      .map(([name, p]) => ({ name, value: propertyText(p) }))
      .filter((p) => p.value);
    ws.pages.push({ id: obj.id, url: obj.url ?? notionPageUrl(obj.id), title, database, properties, nodes, lastEdited: obj.last_edited_time, truncated: state.truncated });
    log(`Notion: read "${title}" (${state.count} blocks${state.truncated ? ", truncated" : ""})`);
    if (state.truncated) ws.skipped.push(`rest of "${title}" (block limit ${limits.maxBlocksPerPage} / depth ${limits.maxDepth})`);
    return state.children;
  };

  const readDatabase = async (id: string, depth: number): Promise<Job[]> => {
    const db = await api.request<{ id: string; url?: string; title?: RichText[]; in_trash?: boolean; data_sources?: { id: string; name?: string }[] }>("GET", `/v1/databases/${id}`);
    const info = { id: db.id, title: plainText(db.title) || "Untitled database", url: db.url ?? notionPageUrl(db.id) };
    const entry: NotionDatabase = { ...info, rows: 0, truncated: false };
    ws.databases.push(entry);
    const children: Job[] = [];
    for (const ds of db.data_sources ?? []) {
      let cursor: string | null | undefined;
      do {
        const room = Math.min(limits.maxRowsPerDatabase - entry.rows, budgetLeft());
        if (room <= 0) {
          entry.truncated = true;
          break;
        }
        const list = await api.request<List<PageObject>>("POST", `/v1/data_sources/${ds.id}/query`, { page_size: Math.min(100, room), ...(cursor ? { start_cursor: cursor } : {}) });
        for (const row of list.results) {
          if (row.object !== "page" || row.in_trash || seen.has(row.id)) continue;
          if (entry.rows >= limits.maxRowsPerDatabase || budgetLeft() <= 0) {
            entry.truncated = true;
            break;
          }
          seen.add(row.id);
          entry.rows++;
          children.push(...(await readPage(row, depth, info)));
        }
        cursor = list.has_more && !entry.truncated ? list.next_cursor : null;
        if (list.has_more && !cursor) entry.truncated = true;
      } while (cursor);
    }
    log(`Notion: database "${info.title}" (${entry.rows} rows${entry.truncated ? ", truncated" : ""})`);
    if (entry.truncated) ws.skipped.push(`rows of "${info.title}" beyond ${entry.rows}`);
    return children;
  };

  while (queue.length) {
    const job = queue.shift()!;
    if (seen.has(job.id)) continue;
    if (budgetLeft() <= 0) {
      ws.skipped.push(`"${job.label}" (page limit ${limits.maxPages})`);
      continue;
    }
    seen.add(job.id);
    try {
      let more: Job[];
      if (job.hint === "database") more = await readDatabase(job.id, job.depth);
      else {
        let page: PageObject | null = null;
        try {
          page = await api.request<PageObject>("GET", `/v1/pages/${job.id}`);
        } catch (e) {
          // A database id fails as a page (400 validation_error or 404); try it as a database.
          if (job.hint === "page" || !(e instanceof NotionApiError) || (e.status !== 400 && e.status !== 404)) throw e;
        }
        if (page?.in_trash) {
          ws.skipped.push(`"${job.label}" (in trash)`);
          continue;
        }
        more = page ? await readPage(page, job.depth) : await readDatabase(job.id, job.depth);
      }
      queue.push(...more);
    } catch (e) {
      if (e instanceof NotionApiError && e.status === 401) throw new Error(`NOTION_TOKEN was rejected by Notion (401 ${e.code || "unauthorized"})`);
      const hint = e instanceof NotionApiError && e.status === 404 ? ` (not found: ${SHARE_HINT})` : "";
      ws.skipped.push(`"${job.label}": ${(e as Error).message}${hint}`);
      log(`Notion: skipped "${job.label}"${hint || ` (${(e as Error).message})`}`);
    }
  }
  return ws;
}

/** Page header (title, database, properties) plus its body as Markdown. */
export function notionPageMarkdown(page: NotionPage): string {
  const head = [`# ${page.title}`];
  if (page.database) head.push(`Row of the Notion database [${page.database.title}](${page.database.url}).`);
  if (page.properties.length) head.push(page.properties.map((p) => `- ${p.name}: ${p.value}`).join("\n"));
  const body = nodesToMarkdown(page.nodes);
  return [...head, ...(body ? [body] : [])].join("\n\n");
}

function collectImages(nodes: NotionNode[], out: RawAsset[] = []): RawAsset[] {
  for (const n of nodes) {
    if (n.type === "image" && n.url) out.push({ url: n.url, alt: oneLine(n.text) || undefined });
    collectImages(n.children, out);
  }
  return out;
}

/** One RawSource per page (database rows included). Notion-hosted image URLs expire after an hour. */
export function notionRawSources(brand: string, ws: NotionWorkspace, fetchedAt = new Date().toISOString()): RawSource[] {
  return ws.pages.map((page) => ({ brand, kind: "notion" as const, url: page.url, fetched_at: fetchedAt, text: notionPageMarkdown(page), assets: collectImages(page.nodes) }));
}

/** Targets given as one string may list several URLs separated by whitespace or commas. */
export function splitNotionTargets(target: string | string[]): string[] {
  return (Array.isArray(target) ? target : [target]).flatMap((t) => t.split(/[\s,]+/)).filter(Boolean);
}

export const notionConnector: Connector = {
  id: "notion",
  kind: "notion",
  label: "Notion",
  available: true,
  async fetch(input: ConnectorInput, log?: ConnectorLog) {
    const ws = await fetchNotionWorkspace(splitNotionTargets(input.target), (input.options ?? {}) as NotionOptions, log);
    return notionRawSources(input.brand, ws);
  },
};
