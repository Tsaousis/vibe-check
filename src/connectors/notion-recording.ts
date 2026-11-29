import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NOTION_API, type NotionFetch } from "./notion";

/**
 * Recorded Notion responses keyed by request: `GET /v1/pages/<id>` or, for POSTs,
 * `POST /v1/data_sources/<id>/query {"page_size":25}` (method, API path without host, JSON body).
 */
export interface NotionRecording {
  _note?: string;
  targets: string[];
  responses: Record<string, { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }>;
}

export const NOTION_RECORDINGS_DIR = path.resolve("fixtures/recordings/notion");

export function notionRequestKey(url: string, init?: { method?: string; body?: string }): string {
  const p = url.startsWith(NOTION_API) ? url.slice(NOTION_API.length) : url;
  return `${(init?.method ?? "GET").toUpperCase()} ${p}${init?.body ? ` ${init.body}` : ""}`;
}

export async function loadNotionRecording(name: string, dir = NOTION_RECORDINGS_DIR): Promise<NotionRecording> {
  return JSON.parse(await readFile(path.join(dir, `${name}.json`), "utf8"));
}

/** A fetch that replays a recording; unknown requests return Notion's 404 so missing fixtures fail loudly. */
export function replayNotionFetch(rec: NotionRecording, overrides: NotionRecording["responses"] = {}): NotionFetch {
  return async (url, init) => {
    const key = notionRequestKey(url, init);
    const r = overrides[key] ?? rec.responses[key];
    if (!r) {
      return Response.json({ object: "error", status: 404, code: "object_not_found", message: `no recorded Notion response for ${key}` }, { status: 404 });
    }
    const body = r.json !== undefined ? JSON.stringify(r.json) : (r.text ?? "");
    return new Response(body, { status: r.status ?? 200, headers: { "content-type": r.json !== undefined ? "application/json" : "text/plain", ...r.headers } });
  };
}

/** Wraps a live fetch and records every response; call save() to write the fixture. */
export function recordingNotionFetch(inner: NotionFetch = (u, i) => fetch(u, i)): { fetch: NotionFetch; save(name: string, targets: string[], dir?: string): Promise<string> } {
  const responses: NotionRecording["responses"] = {};
  return {
    async fetch(url, init) {
      const res = await inner(url, init);
      const text = await res.clone().text();
      const isJson = (res.headers.get("content-type") ?? "").includes("json");
      responses[notionRequestKey(url, init)] = isJson ? { status: res.status, json: JSON.parse(text) } : { status: res.status, text };
      return res;
    },
    async save(name, targets, dir = NOTION_RECORDINGS_DIR) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${name}.json`);
      await writeFile(file, JSON.stringify({ targets, responses }, null, 2));
      return file;
    },
  };
}

/** Every recording under the directory merged into one replay fetch (recorded mode without NOTION_TOKEN). */
export async function replayAllNotionRecordings(dir = NOTION_RECORDINGS_DIR): Promise<NotionFetch> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".json"));
  const merged: NotionRecording = { targets: [], responses: {} };
  for (const f of names) {
    const rec = await loadNotionRecording(f.slice(0, -5), dir);
    merged.targets.push(...rec.targets);
    Object.assign(merged.responses, rec.responses);
  }
  return replayNotionFetch(merged);
}
