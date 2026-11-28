import { withRecording } from "@/ai/recorded";
import { useRecordedFixtures } from "@/lib/env";

export interface HttpResponse {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

/** `maxBytes`: responses announcing a larger content-length come back as 413 with an empty body. */
export type HttpGet = (url: string, opts?: { maxBytes?: number }) => Promise<HttpResponse>;

const UA = "Mozilla/5.0 (compatible; VibeCheckBot/0.1; +https://github.com/Tsaousis/vibe-check)";

async function liveGet(url: string, opts: { maxBytes?: number } = {}): Promise<HttpResponse> {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "*/*" }, redirect: "follow" });
  const length = Number(res.headers.get("content-length") ?? 0);
  if (opts.maxBytes && length > opts.maxBytes) {
    await res.body?.cancel();
    return { url: res.url || url, status: 413, contentType: res.headers.get("content-type") ?? "", body: Buffer.alloc(0) };
  }
  return {
    url: res.url || url,
    status: res.status,
    contentType: res.headers.get("content-type") ?? "",
    body: Buffer.from(await res.arrayBuffer()),
  };
}

/**
 * Plain HTTP GET for connectors. With VIBE_RECORDED_FIXTURES=1 responses replay from
 * fixtures/recordings/http/ (record with VIBE_RECORD_FIXTURES=1), so tests stay offline.
 */
export function getHttp(): HttpGet {
  if (!useRecordedFixtures()) return liveGet;
  return async (url, opts = {}) => {
    const r = await withRecording("http", { url, ...opts }, async () => {
      const res = await liveGet(url, opts);
      return { ...res, body: res.body.toString("base64") };
    });
    return { ...r, body: Buffer.from(r.body, "base64") };
  };
}
