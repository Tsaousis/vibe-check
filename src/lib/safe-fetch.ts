import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { pipeline, type Readable } from "node:stream";

/**
 * GET for caller-supplied URLs (onboarding scrapes): http(s) on default ports only,
 * every hop (redirects included) must resolve to a public address, and the body is
 * streamed with a byte cap instead of being buffered in full.
 */

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const PRIVATE_V4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  return PRIVATE_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (n & mask) === (ipv4ToInt(base) & mask);
  });
}

function expandIpv6(ip: string): number[] | null {
  let addr = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    addr = addr.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = addr.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : [];
  const fill = addr.includes("::") ? 8 - h.length - t.length : 0;
  const parts = [...h, ...Array(Math.max(0, fill)).fill("0"), ...t].map((p) => parseInt(p, 16));
  return parts.length === 8 && parts.every((p) => Number.isFinite(p)) ? parts : null;
}

/** True for loopback, private, link-local, CGNAT, multicast, reserved and documentation ranges. */
export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip.replace(/^\[|\]$/g, ""));
  if (family === 4) return isPrivateIpv4(ip);
  if (family !== 6) return true;
  const p = expandIpv6(ip);
  if (!p) return true;
  if (p.every((x) => x === 0)) return true; // ::
  if (p.slice(0, 7).every((x) => x === 0) && p[7] === 1) return true; // ::1
  const mappedV4 = (p.slice(0, 5).every((x) => x === 0) && (p[5] === 0xffff || p[5] === 0)) || (p[0] === 0x64 && p[1] === 0xff9b);
  if (mappedV4) {
    return isPrivateIpv4(`${p[6] >> 8}.${p[6] & 0xff}.${p[7] >> 8}.${p[7] & 0xff}`);
  }
  if ((p[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((p[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((p[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((p[0] & 0xff00) === 0xff00) return true; // multicast
  if (p[0] === 0x2001 && p[1] === 0x0db8) return true; // documentation
  return false;
}

/** Throws `UnsafeUrlError` unless the URL is http(s) on a default port with a public host name or IP. */
export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That doesn't look like a valid website URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("Only http(s) URLs can be read.");
  if (url.username || url.password) throw new UnsafeUrlError("URLs with credentials can't be read.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new UnsafeUrlError("Only standard web ports (80, 443) can be read.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new UnsafeUrlError("Private or local network addresses can't be read.");
    return url;
  }
  if (!host.includes(".") || host === "localhost" || /\.(localhost|local|internal|lan|home|arpa)$/.test(host)) {
    throw new UnsafeUrlError("Private or local network addresses can't be read.");
  }
  return url;
}

/** DNS lookup that refuses to connect to private addresses (checked per connection, so redirects and rebinding are covered). */
const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (!list.length || bad) {
      return callback(new UnsafeUrlError(`Refusing to connect to private address for ${hostname}`), "", 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

export interface SafeGetOptions {
  accept?: string;
  userAgent?: string;
  timeoutMs?: number;
  /** Byte cap on the (decoded) body. */
  maxBytes: number;
  /** "truncate" keeps the first `maxBytes`; "reject" returns null when the body is larger. */
  overflow?: "truncate" | "reject";
  maxRedirects?: number;
  signal?: AbortSignal;
}

export interface SafeGetResult {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

function requestOnce(url: URL, opts: SafeGetOptions, signal: AbortSignal): Promise<{ res: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        headers: {
          "user-agent": opts.userAgent ?? "Mozilla/5.0 (compatible; VibeCheckBot/0.1)",
          accept: opts.accept ?? "*/*",
          "accept-encoding": "gzip, deflate, br",
        },
        lookup: publicOnlyLookup,
        signal,
      },
      (res) => resolve({ res }),
    );
    req.on("error", reject);
    req.end();
  });
}

function decoded(res: http.IncomingMessage): Readable {
  const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
  const noop = () => {};
  if (enc === "gzip" || enc === "x-gzip") return pipeline(res, createGunzip(), noop);
  if (enc === "deflate") return pipeline(res, createInflate(), noop);
  if (enc === "br") return pipeline(res, createBrotliDecompress(), noop);
  return res;
}

async function readCapped(stream: Readable, maxBytes: number, overflow: "truncate" | "reject"): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const buf = chunk as Buffer;
      if (total + buf.length > maxBytes) {
        if (overflow === "reject") return null;
        chunks.push(buf.subarray(0, maxBytes - total));
        total = maxBytes;
        break;
      }
      chunks.push(buf);
      total += buf.length;
    }
  } finally {
    stream.destroy();
  }
  return Buffer.concat(chunks, total);
}

/** Returns null on any network error, unsafe address, non-2xx status or (with overflow "reject") an oversized body. */
export async function safeGet(rawUrl: string, opts: SafeGetOptions): Promise<SafeGetResult | null> {
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 5500);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const overflow = opts.overflow ?? "truncate";
  let current = rawUrl;
  try {
    for (let hop = 0; hop <= (opts.maxRedirects ?? 4); hop++) {
      const url = assertPublicHttpUrl(current);
      const { res } = await requestOnce(url, opts, signal);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        current = new URL(res.headers.location, url).toString();
        continue;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        return null;
      }
      const contentType = String(res.headers["content-type"] ?? "");
      const length = Number(res.headers["content-length"] ?? 0);
      if (overflow === "reject" && length > opts.maxBytes) {
        res.destroy();
        return null;
      }
      const body = await readCapped(decoded(res), opts.maxBytes, overflow);
      if (!body) return null;
      return { url: url.toString(), status, contentType, body };
    }
    return null;
  } catch {
    return null;
  }
}
