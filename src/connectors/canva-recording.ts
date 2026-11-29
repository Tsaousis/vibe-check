import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CANVA_API, type CanvaFetch } from "./canva";

/**
 * Recorded Canva responses. Key: `GET <path>` for API reads (host stripped), `POST <path> <json body>`
 * for export jobs, and the full URL for PNG downloads. Binary bodies are base64.
 */
export interface CanvaRecording {
  _note?: string;
  responses: Record<string, { status?: number; json?: unknown; text?: string; base64?: string; contentType?: string }>;
}

export const CANVA_RECORDINGS_DIR = path.resolve("fixtures/recordings/canva");

export function canvaRecordingKey(url: string, init?: { method?: string; body?: string }): string {
  const method = init?.method ?? "GET";
  if (!url.startsWith(CANVA_API)) return url;
  const p = url.slice(CANVA_API.length);
  return method === "GET" ? `GET ${p}` : `${method} ${p} ${init?.body ?? ""}`.trim();
}

export async function loadCanvaRecording(name: string, dir = CANVA_RECORDINGS_DIR): Promise<CanvaRecording> {
  return JSON.parse(await readFile(path.join(dir, `${name}.json`), "utf8"));
}

/** A fetch that replays a recording; unknown requests return 404 so missing fixtures fail loudly. */
export function replayCanvaFetch(rec: CanvaRecording, overrides: CanvaRecording["responses"] = {}): CanvaFetch {
  return async (url, init) => {
    const key = canvaRecordingKey(url, init);
    const r = overrides[key] ?? rec.responses[key];
    if (!r) return new Response(`no recorded Canva response for ${key}`, { status: 404 });
    const body = r.json !== undefined ? JSON.stringify(r.json) : r.base64 !== undefined ? Buffer.from(r.base64, "base64") : (r.text ?? "");
    const contentType = r.contentType ?? (r.json !== undefined ? "application/json" : "text/plain");
    return new Response(body, { status: r.status ?? 200, headers: { "content-type": contentType } });
  };
}

/** Wraps a live fetch and records every response except OAuth token calls; call save() to write the fixture. */
export function recordingCanvaFetch(inner: CanvaFetch = (u, i) => fetch(u, i)): { fetch: CanvaFetch; save(name: string, dir?: string): Promise<string> } {
  const responses: CanvaRecording["responses"] = {};
  return {
    async fetch(url, init) {
      const res = await inner(url, init);
      if (url.includes("/oauth/")) return res;
      const contentType = res.headers.get("content-type") ?? "";
      const bytes = Buffer.from(await res.clone().arrayBuffer());
      responses[canvaRecordingKey(url, init)] = contentType.includes("json")
        ? { status: res.status, json: JSON.parse(bytes.toString("utf8")) }
        : contentType.startsWith("text/")
          ? { status: res.status, text: bytes.toString("utf8"), contentType }
          : { status: res.status, base64: bytes.toString("base64"), contentType };
      return res;
    },
    async save(name, dir = CANVA_RECORDINGS_DIR) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${name}.json`);
      await writeFile(file, JSON.stringify({ responses }, null, 2));
      return file;
    },
  };
}
