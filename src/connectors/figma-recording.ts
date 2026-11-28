import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { FIGMA_API, type FetchLike } from "./figma";

/** Recorded Figma responses: request URL (API paths without host) -> response. */
export interface FigmaRecording {
  _note?: string;
  fileKey: string;
  responses: Record<string, { status?: number; json?: unknown; text?: string; contentType?: string }>;
}

export const FIGMA_RECORDINGS_DIR = path.resolve("fixtures/recordings/figma");

const keyFor = (url: string) => (url.startsWith(FIGMA_API) ? url.slice(FIGMA_API.length) : url);

export async function loadFigmaRecording(name: string, dir = FIGMA_RECORDINGS_DIR): Promise<FigmaRecording> {
  return JSON.parse(await readFile(path.join(dir, `${name}.json`), "utf8"));
}

/** A fetch that replays a recording; unknown URLs return 404 so missing fixtures fail loudly. */
export function replayFigmaFetch(rec: FigmaRecording, overrides: FigmaRecording["responses"] = {}): FetchLike {
  return async (url) => {
    const r = overrides[keyFor(url)] ?? rec.responses[keyFor(url)];
    if (!r) return new Response(`no recorded Figma response for ${keyFor(url)}`, { status: 404 });
    const body = r.json !== undefined ? JSON.stringify(r.json) : (r.text ?? "");
    const contentType = r.contentType ?? (r.json !== undefined ? "application/json" : "text/plain");
    return new Response(body, { status: r.status ?? 200, headers: { "content-type": contentType } });
  };
}

/** Wraps a live fetch and records every response; call save() to write the fixture. */
export function recordingFigmaFetch(inner: FetchLike = (u, i) => fetch(u, i)): { fetch: FetchLike; save(name: string, fileKey: string, dir?: string): Promise<string> } {
  const responses: FigmaRecording["responses"] = {};
  return {
    async fetch(url, init) {
      const res = await inner(url, init);
      const contentType = res.headers.get("content-type") ?? "";
      const text = await res.clone().text();
      responses[keyFor(url)] = contentType.includes("json")
        ? { status: res.status, json: JSON.parse(text) }
        : { status: res.status, text, contentType };
      return res;
    },
    async save(name, fileKey, dir = FIGMA_RECORDINGS_DIR) {
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${name}.json`);
      await writeFile(file, JSON.stringify({ fileKey, responses }, null, 2));
      return file;
    },
  };
}
