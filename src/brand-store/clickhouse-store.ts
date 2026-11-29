import type { ClickHouseClient } from "@clickhouse/client";
import {
  parseFrontmatter,
  type AssetMeta,
  type BrandFile,
  type FileEntry,
  type FileVersion,
  type GrepMatch,
  type Proposal,
  type ProposalEvent,
  type RetrievalEvent,
  type SearchHit,
  type SourceRecord,
  type SourceSyncRun,
  type WriteFileInput,
} from "@/domain";
import { DiskAssets, type AssetStore } from "./assets";
import { compileGrepPattern } from "./grep-pattern";
import { assertBrandId, normalizePath, normalizePrefix } from "./paths";
import type { BrandStore } from "./types";

interface FileRow {
  brand: string;
  path: string;
  version: number;
  content: string;
  frontmatter: string;
  source: string;
  author: string;
  deleted: number;
  ts: string;
}

const FILE_COLS = "brand, path, version, content, frontmatter, source, author, deleted, ts";

interface SourceRecordRow {
  brand: string;
  kind: string;
  record_id: string;
  container_id: string;
  container_name: string;
  thread_id: string;
  author_id: string;
  author_name: string;
  posted_at: string;
  permalink: string;
  text: string;
  files: string;
  fetched_at: string;
}

const SOURCE_RECORD_COLS =
  "brand, kind, record_id, container_id, container_name, thread_id, author_id, author_name, posted_at, permalink, text, files, fetched_at";

/** ClickHouse returns "YYYY-MM-DD hh:mm:ss.sss" in UTC. */
function toIso(ts: string): string {
  return ts.includes("T") ? ts : ts.replace(" ", "T") + "Z";
}

function rowToVersion(r: FileRow): FileVersion {
  return {
    brand: r.brand,
    path: r.path,
    version: Number(r.version),
    content: r.content,
    frontmatter: r.frontmatter ? JSON.parse(r.frontmatter) : {},
    source: r.source,
    author: r.author,
    deleted: Number(r.deleted) === 1,
    ts: toIso(r.ts),
  };
}

export class ClickHouseBrandStore implements BrandStore {
  private readonly assets: AssetStore;

  constructor(
    private readonly ch: ClickHouseClient,
    assets: string | AssetStore,
  ) {
    this.assets = typeof assets === "string" ? new DiskAssets(assets) : assets;
  }

  private async rows<T>(query: string, params: Record<string, unknown> = {}): Promise<T[]> {
    const rs = await this.ch.query({ query, query_params: params, format: "JSONEachRow" });
    return rs.json<T>();
  }

  /** Latest Version per path for a Brand (deleted ones included; callers filter). */
  private async latestRows(brand: string, prefix = ""): Promise<FileRow[]> {
    return this.rows<FileRow>(
      `SELECT ${FILE_COLS} FROM file_versions
       WHERE brand = {brand:String} AND startsWith(path, {prefix:String})
       ORDER BY path ASC, version DESC, ts DESC
       LIMIT 1 BY path`,
      { brand, prefix },
    );
  }

  private async currentFiles(brand: string, prefix = ""): Promise<BrandFile[]> {
    return (await this.latestRows(assertBrandId(brand), normalizePrefix(prefix))).filter((r) => !Number(r.deleted)).map(rowToVersion);
  }

  async listBrands(): Promise<string[]> {
    const rows = await this.rows<{ brand: string }>(
      `SELECT brand FROM (
         SELECT brand, path, argMax(deleted, (version, ts)) AS d FROM file_versions GROUP BY brand, path
       ) WHERE d = 0 GROUP BY brand ORDER BY brand`,
    );
    return rows.map((r) => r.brand);
  }

  async hasBrand(brand: string): Promise<boolean> {
    const rows = await this.rows<{ d: number }>(
      `SELECT argMax(deleted, (version, ts)) AS d FROM file_versions WHERE brand = {brand:String} GROUP BY path HAVING d = 0 LIMIT 1`,
      { brand: assertBrandId(brand) },
    );
    return rows.length > 0;
  }

  async listFiles(brand: string, opts: { prefix?: string } = {}): Promise<FileEntry[]> {
    return (await this.currentFiles(brand, opts.prefix)).map((f) => ({
      path: f.path,
      version: f.version,
      ts: f.ts,
      size: Buffer.byteLength(f.content),
    }));
  }

  async readFile(brand: string, path: string, version?: number): Promise<BrandFile | null> {
    const p = normalizePath(path);
    assertBrandId(brand);
    const rows =
      version === undefined
        ? await this.rows<FileRow>(
            `SELECT ${FILE_COLS} FROM file_versions WHERE brand = {brand:String} AND path = {path:String} ORDER BY version DESC, ts DESC LIMIT 1`,
            { brand, path: p },
          )
        : await this.rows<FileRow>(
            `SELECT ${FILE_COLS} FROM file_versions WHERE brand = {brand:String} AND path = {path:String} AND version = {version:UInt32} ORDER BY ts DESC LIMIT 1`,
            { brand, path: p, version },
          );
    if (rows.length === 0) return null;
    const v = rowToVersion(rows[0]);
    if (version === undefined && v.deleted) return null;
    return v;
  }

  async writeFile(input: WriteFileInput): Promise<FileVersion> {
    const brand = assertBrandId(input.brand);
    const path = normalizePath(input.path);
    const [{ max }] = await this.rows<{ max: number }>(
      `SELECT max(version) AS max FROM file_versions WHERE brand = {brand:String} AND path = {path:String}`,
      { brand, path },
    );
    const deleted = input.deleted === true;
    const content = deleted ? "" : input.content;
    const version: FileVersion = {
      brand,
      path,
      version: Number(max ?? 0) + 1,
      content,
      frontmatter: deleted ? {} : parseFrontmatter(content).frontmatter,
      source: input.source,
      author: input.author,
      deleted,
      ts: new Date().toISOString(),
    };
    await this.ch.insert({
      table: "file_versions",
      format: "JSONEachRow",
      values: [
        {
          brand,
          path,
          version: version.version,
          content,
          frontmatter: JSON.stringify(version.frontmatter),
          source: version.source,
          author: version.author,
          deleted: deleted ? 1 : 0,
          ts: version.ts,
        },
      ],
    });
    return version;
  }

  async deleteFile(brand: string, path: string, meta: { source: string; author: string }): Promise<FileVersion> {
    return this.writeFile({ brand, path, content: "", deleted: true, ...meta });
  }

  async fileHistory(brand: string, path: string): Promise<FileVersion[]> {
    const rows = await this.rows<FileRow>(
      `SELECT ${FILE_COLS} FROM file_versions WHERE brand = {brand:String} AND path = {path:String} ORDER BY version DESC, ts DESC`,
      { brand: assertBrandId(brand), path: normalizePath(path) },
    );
    return rows.map(rowToVersion);
  }

  async grep(brand: string, pattern: string, opts: { ignoreCase?: boolean; prefix?: string; limit?: number } = {}): Promise<GrepMatch[]> {
    const re = compileGrepPattern(pattern, opts.ignoreCase);
    const limit = opts.limit ?? 200;
    const out: GrepMatch[] = [];
    for (const f of await this.currentFiles(brand, opts.prefix)) {
      const lines = f.content.split("\n");
      for (let i = 0; i < lines.length && out.length < limit; i++) {
        if (re.test(lines[i])) out.push({ path: f.path, line: i + 1, text: lines[i] });
      }
    }
    return out;
  }

  async search(brand: string, query: string, opts: { limit?: number } = {}): Promise<SearchHit[]> {
    const terms = query.toLowerCase().split(/\W+/).filter((t) => t.length > 1);
    if (terms.length === 0) return [];
    const hits: SearchHit[] = [];
    for (const f of await this.currentFiles(brand)) {
      const hay = f.content.toLowerCase();
      const pathHay = f.path.toLowerCase();
      let score = 0;
      for (const t of terms) {
        score += hay.split(t).length - 1;
        if (pathHay.includes(t)) score += 5;
      }
      if (score === 0) continue;
      const idx = Math.max(0, ...terms.map((t) => hay.indexOf(t)).filter((i) => i >= 0).slice(0, 1));
      const snippet = f.content.slice(Math.max(0, idx - 80), idx + 160).replace(/\s+/g, " ").trim();
      hits.push({ path: f.path, score, snippet });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 10);
  }

  writeAsset(brand: string, path: string, data: Uint8Array, meta?: Omit<AssetMeta, "path">): Promise<AssetMeta> {
    return this.assets.write(brand, path, data, meta);
  }
  readAsset(brand: string, path: string) {
    return this.assets.read(brand, path);
  }
  listAssets(brand: string): Promise<AssetMeta[]> {
    return this.assets.list(brand);
  }

  async appendProposalEvent(event: Omit<ProposalEvent, "ts"> & { ts?: string }): Promise<void> {
    await this.ch.insert({
      table: "proposal_events",
      format: "JSONEachRow",
      values: [
        {
          proposal_id: event.proposalId,
          brand: assertBrandId(event.brand),
          status: event.status,
          payload: JSON.stringify(event.payload),
          ts: event.ts ?? new Date().toISOString(),
        },
      ],
    });
  }

  async listProposals(brand: string, opts: { status?: Proposal["status"] } = {}): Promise<Proposal[]> {
    const rows = await this.rows<{ proposal_id: string; status: string; payload: string; ts: string }>(
      `SELECT proposal_id, status, payload, ts FROM proposal_events WHERE brand = {brand:String} ORDER BY ts ASC, if(status = 'pending', 0, 1) ASC`,
      { brand: assertBrandId(brand) },
    );
    const byId = new Map<string, Proposal>();
    for (const r of rows) {
      const payload = JSON.parse(r.payload) as Record<string, unknown>;
      const prev = byId.get(r.proposal_id);
      if (r.status === "pending") {
        byId.set(r.proposal_id, { ...(payload as unknown as Proposal), id: r.proposal_id, brand, status: "pending", createdAt: toIso(r.ts) });
      } else if (prev) {
        byId.set(r.proposal_id, {
          ...prev,
          ...(payload.proposal as Partial<Proposal> | undefined),
          status: r.status as Proposal["status"],
          decidedAt: toIso(r.ts),
          decidedBy: (payload.decidedBy as string | undefined) ?? prev.decidedBy,
        });
      }
    }
    return [...byId.values()]
      .filter((p) => !opts.status || p.status === opts.status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getProposal(brand: string, id: string): Promise<Proposal | null> {
    return (await this.listProposals(brand)).find((p) => p.id === id) ?? null;
  }

  async logEvent(event: Omit<RetrievalEvent, "ts"> & { ts?: string }): Promise<void> {
    await this.logEvents([event]);
  }

  async logEvents(events: (Omit<RetrievalEvent, "ts"> & { ts?: string })[]): Promise<void> {
    if (events.length === 0) return;
    await this.ch.insert({
      table: "events",
      format: "JSONEachRow",
      values: events.map((event) => ({
        ts: event.ts ?? new Date().toISOString(),
        brand: assertBrandId(event.brand),
        client: event.client,
        tool: event.tool,
        args: JSON.stringify(event.args ?? {}),
        result_summary: event.resultSummary,
        score: event.score ?? null,
      })),
    });
  }

  async listEvents(brand: string, opts: { limit?: number; tool?: string } = {}): Promise<RetrievalEvent[]> {
    const rows = await this.rows<{ ts: string; brand: string; client: string; tool: string; args: string; result_summary: string; score: number | null }>(
      `SELECT ts, brand, client, tool, args, result_summary, score FROM events
       WHERE brand = {brand:String} AND ({tool:String} = '' OR tool = {tool:String})
       ORDER BY ts DESC LIMIT {limit:UInt32}`,
      { brand: assertBrandId(brand), tool: opts.tool ?? "", limit: opts.limit ?? 100 },
    );
    return rows.map((r) => ({
      ts: toIso(r.ts),
      brand: r.brand,
      client: r.client,
      tool: r.tool,
      args: JSON.parse(r.args || "{}"),
      resultSummary: r.result_summary,
      score: r.score,
    }));
  }

  async appendSourceRecords(records: SourceRecord[]): Promise<void> {
    if (records.length === 0) return;
    await this.ch.insert({
      table: "source_records",
      format: "JSONEachRow",
      values: records.map((r) => ({
        brand: assertBrandId(r.brand),
        kind: r.kind,
        record_id: r.id,
        container_id: r.containerId,
        container_name: r.containerName,
        thread_id: r.threadId,
        author_id: r.authorId,
        author_name: r.authorName,
        posted_at: r.postedAt,
        permalink: r.permalink,
        text: r.text,
        files: JSON.stringify(r.files),
        status: "unreviewed",
        fetched_at: r.fetchedAt,
      })),
    });
  }

  async listSourceRecords(brand: string, kind: SourceRecord["kind"], opts: { limit?: number; ids?: string[] } = {}): Promise<SourceRecord[]> {
    if (opts.ids && opts.ids.length === 0) return [];
    const rows = await this.rows<SourceRecordRow>(
      `SELECT * FROM (
         SELECT ${SOURCE_RECORD_COLS} FROM source_records
         WHERE brand = {brand:String} AND kind = {kind:String}${opts.ids ? " AND record_id IN {ids:Array(String)}" : ""}
         ORDER BY record_id ASC, fetched_at DESC
         LIMIT 1 BY record_id
       ) ORDER BY posted_at ASC, record_id ASC LIMIT {limit:UInt32}`,
      { brand: assertBrandId(brand), kind, limit: opts.limit ?? 100_000, ids: opts.ids ?? [] },
    );
    return rows.map((r) => ({
      brand: r.brand,
      kind: r.kind as SourceRecord["kind"],
      id: r.record_id,
      containerId: r.container_id,
      containerName: r.container_name,
      threadId: r.thread_id,
      authorId: r.author_id,
      authorName: r.author_name,
      postedAt: toIso(r.posted_at),
      permalink: r.permalink,
      text: r.text,
      files: JSON.parse(r.files || "[]"),
      status: "unreviewed",
      fetchedAt: toIso(r.fetched_at),
    }));
  }

  async saveSourceCursor(brand: string, kind: SourceRecord["kind"], cursor: Record<string, unknown>): Promise<void> {
    await this.ch.insert({
      table: "source_cursors",
      format: "JSONEachRow",
      values: [{ brand: assertBrandId(brand), kind, cursor: JSON.stringify(cursor), ts: new Date().toISOString() }],
    });
  }

  async readSourceCursor(brand: string, kind: SourceRecord["kind"]): Promise<Record<string, unknown> | null> {
    const rows = await this.rows<{ cursor: string }>(
      `SELECT cursor FROM source_cursors WHERE brand = {brand:String} AND kind = {kind:String} ORDER BY ts DESC LIMIT 1`,
      { brand: assertBrandId(brand), kind },
    );
    return rows.length ? JSON.parse(rows[0].cursor) : null;
  }

  async appendSourceSyncRun(run: SourceSyncRun): Promise<void> {
    await this.ch.insert({
      table: "source_sync_runs",
      format: "JSONEachRow",
      values: [
        { brand: assertBrandId(run.brand), kind: run.kind, run_id: run.id, status: run.status, started_at: run.startedAt, finished_at: run.finishedAt, run: JSON.stringify(run) },
      ],
    });
  }

  async listSourceSyncRuns(brand: string, kind: SourceRecord["kind"], opts: { limit?: number; status?: SourceSyncRun["status"][] } = {}): Promise<SourceSyncRun[]> {
    const rows = await this.rows<{ run: string }>(
      `SELECT run FROM source_sync_runs
       WHERE brand = {brand:String} AND kind = {kind:String}${opts.status?.length ? " AND status IN {status:Array(String)}" : ""}
       ORDER BY finished_at DESC, run_id DESC LIMIT {limit:UInt32}`,
      { brand: assertBrandId(brand), kind, limit: opts.limit ?? 20, status: opts.status ?? [] },
    );
    return rows.map((r) => JSON.parse(r.run) as SourceSyncRun);
  }

  async close(): Promise<void> {
    await this.ch.close();
  }
}

export const MAX_GREP_PATTERN = 200;
/** Shapes that can backtrack exponentially: a quantified group that itself repeats or alternates, or a backreference. */
const UNSAFE_REGEX = /\([^)]*([*+?}]|\|)[^)]*\)\s*[*+{]|\\[1-9]|\\k</;

/** grep runs synchronously on remote input (MCP), so risky or overlong patterns are matched as plain text. */
export function grepRegExp(pattern: string, flags = ""): RegExp {
  const literal = () => new RegExp(pattern.slice(0, MAX_GREP_PATTERN).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
  if (pattern.length > MAX_GREP_PATTERN || UNSAFE_REGEX.test(pattern)) return literal();
  try {
    return new RegExp(pattern, flags);
  } catch {
    return literal();
  }
}
