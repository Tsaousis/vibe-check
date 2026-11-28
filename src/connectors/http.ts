import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { withRecording } from "@/ai/recorded";
import { useRecordedFixtures } from "@/lib/env";

export interface HttpResponse {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

/** `maxBytes`: larger responses (by content-length or bytes streamed) come back as 413 with an empty body. */
export type HttpGet = (url: string, opts?: { maxBytes?: number }) => Promise<HttpResponse>;

const UA = "Mozilla/5.0 (compatible; VibeCheckBot/0.1; +https://github.com/Tsaousis/vibe-check)";
const MAX_REDIRECTS = 5;

const PRIVATE = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, prefix, "ipv6");

function isPrivateAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return PRIVATE.check(mapped, "ipv4");
  return PRIVATE.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

/**
 * Rejects non-http(s) URLs and hosts resolving to loopback, private, link-local (cloud metadata)
 * or other non-public addresses, so publisher-controlled URLs can't reach internal services.
 */
export async function assertPublicUrl(url: string): Promise<URL> {
  const u = new URL(url);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`Blocked non-http(s) URL: ${url}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error(`Blocked private address for ${u.hostname}`);
  return u;
}

async function readCapped(res: Response, maxBytes?: number): Promise<Buffer | null> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (maxBytes && total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Live GET with SSRF checks on every redirect hop and a running `maxBytes` cap (content-length may be absent). */
export async function liveGet(url: string, opts: { maxBytes?: number } = {}): Promise<HttpResponse> {
  let current = url;
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { headers: { "user-agent": UA, accept: "*/*" }, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      if (hop >= MAX_REDIRECTS) throw new Error(`Too many redirects: ${url}`);
      current = new URL(location, current).toString();
      continue;
    }
    const contentType = res.headers.get("content-type") ?? "";
    const length = Number(res.headers.get("content-length") ?? 0);
    const body = opts.maxBytes && length > opts.maxBytes ? (await res.body?.cancel(), null) : await readCapped(res, opts.maxBytes);
    if (!body) return { url: current, status: 413, contentType, body: Buffer.alloc(0) };
    return { url: current, status: res.status, contentType, body };
  }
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
