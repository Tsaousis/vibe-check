import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export interface FetchResult {
  url: string;
  /** URL after redirects; used to detect login walls. */
  finalUrl: string;
  status: number;
  contentType: string;
  body: Uint8Array;
}

/** The only way connectors touch the network, so tests replay recorded fixtures. */
export type Fetcher = (url: string) => Promise<FetchResult>;

export const USER_AGENT = "VibeCheckBot/0.1 (+https://github.com/Costopoulos/vibe-check)";
const ROBOTS_TOKEN = "vibecheckbot";

export interface HttpFetcherOptions {
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
}

/** True for addresses on the public internet; false for loopback, private, link-local and similar ranges. */
export function isPublicAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  const hex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  const v4 = hex
    ? [parseInt(hex[1], 16) >> 8, parseInt(hex[1], 16) & 255, parseInt(hex[2], 16) >> 8, parseInt(hex[2], 16) & 255].join(".")
    : lower.startsWith("::ffff:") ? lower.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
    );
  }
  const x = lower;
  return !(x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff"));
}

/** Throws unless the URL is http(s) and its host resolves only to public addresses. */
export async function assertPublic(url: string): Promise<void> {
  const u = new URL(url);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`blocked protocol ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length || !addrs.every(isPublicAddress)) throw new Error(`blocked non-public address for ${u.hostname}`);
}

const MAX_REDIRECTS = 5;

/** Fetches public URLs only: every hop, including redirects, must resolve to a public address. */
export function httpFetcher({ timeoutMs = 10_000, maxBytes = 5_000_000, userAgent = USER_AGENT }: HttpFetcherOptions = {}): Fetcher {
  return async (url) => {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      let current = url;
      let res: Response;
      // Some sites (e.g. n26.com) redirect in a loop until the cookie they set is sent back.
      const cookies = new Map<string, Map<string, string>>();
      for (let hop = 0; ; hop++) {
        await assertPublic(current);
        const host = new URL(current).host;
        const jar = cookies.get(host);
        const cookie = jar ? [...jar].map(([k, v]) => `${k}=${v}`).join("; ") : "";
        res = await fetch(current, {
          redirect: "manual",
          signal,
          headers: { "user-agent": userAgent, accept: "text/html,text/css,image/*,*/*;q=0.8", ...(cookie ? { cookie } : {}) },
        });
        for (const line of res.headers.getSetCookie()) {
          const [pair] = line.split(";");
          const eq = pair.indexOf("=");
          if (eq > 0) cookies.set(host, (cookies.get(host) ?? new Map()).set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim()));
        }
        const next = res.headers.get("location");
        if (res.status < 300 || res.status >= 400 || !next) break;
        if (hop >= MAX_REDIRECTS) throw new Error("too many redirects");
        await res.body?.cancel();
        current = new URL(next, current).toString();
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      return {
        url,
        finalUrl: current,
        status: res.status,
        contentType: res.headers.get("content-type") ?? "",
        body: buf.byteLength > maxBytes ? new Uint8Array() : buf,
      };
    } catch (e) {
      return { url, finalUrl: url, status: 0, contentType: `error: ${(e as Error).message}`, body: new Uint8Array() };
    }
  };
}

interface FixtureEntry {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  file: string | null;
}

const fixtureKey = (url: string) => createHash("sha1").update(url).digest("hex").slice(0, 16);

/** Wraps a Fetcher and records every response (gzipped) into `dir`; call `flush()` when done. */
export function recordingFetcher(inner: Fetcher, dir: string) {
  const entries = new Map<string, FixtureEntry>();
  const pending: Promise<void>[] = [];
  const fetcher: Fetcher = async (url) => {
    const res = await inner(url);
    const file = res.body.byteLength ? `${fixtureKey(url)}.gz` : null;
    entries.set(url, { url, finalUrl: res.finalUrl, status: res.status, contentType: res.contentType, file });
    if (file) pending.push(mkdir(dir, { recursive: true }).then(() => writeFile(join(dir, file), gzipSync(res.body))));
    return res;
  };
  const flush = async () => {
    await Promise.all(pending);
    await mkdir(dir, { recursive: true });
    const list = [...entries.values()].sort((a, b) => a.url.localeCompare(b.url));
    await writeFile(join(dir, "index.json"), JSON.stringify(list, null, 2) + "\n");
  };
  return { fetcher, flush };
}

const SAFE_FIXTURE_FILE = /^[a-zA-Z0-9_-]+\.gz$/;

async function resolveContainedFile(baseDir: string, file: string): Promise<string> {
  if (!SAFE_FIXTURE_FILE.test(file)) {
    throw new Error(`Invalid fixture file name: ${file}`);
  }
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(resolvedBase, file);
  if (!resolvedTarget.startsWith(resolvedBase + sep)) {
    throw new Error(`Fixture path escapes base directory: ${file}`);
  }
  const [realBase, realTarget] = await Promise.all([realpath(resolvedBase), realpath(resolvedTarget)]);
  if (!realTarget.startsWith(realBase + sep)) {
    throw new Error(`Fixture symlink escapes base directory: ${file}`);
  }
  return realTarget;
}

/** Replays a directory written by `recordingFetcher`. Unknown URLs answer 404. */
export function fixtureFetcher(dir: string): Fetcher {
  const baseDir = resolve(dir);
  let index: Promise<Map<string, FixtureEntry>> | null = null;
  const load = () =>
    (index ??= readFile(resolve(baseDir, "index.json"), "utf8").then(
      (t) => new Map((JSON.parse(t) as FixtureEntry[]).map((e) => [e.url, e])),
    ));
  return async (url) => {
    const e = (await load()).get(url);
    if (!e) return { url, finalUrl: url, status: 404, contentType: "", body: new Uint8Array() };
    const body = e.file
      ? new Uint8Array(gunzipSync(await readFile(await resolveContainedFile(baseDir, e.file))))
      : new Uint8Array();
    return { url, finalUrl: e.finalUrl, status: e.status, contentType: e.contentType, body };
  };
}

export const decodeText = (body: Uint8Array) => new TextDecoder("utf-8").decode(body);

interface RobotsGroup {
  agents: string[];
  rules: { allow: boolean; path: string }[];
}

function parseRobots(txt: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let cur: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (key === "allow" || key === "disallow") && val) cur.rules.push({ allow: key === "allow", path: val });
    }
  }
  return groups;
}

const ruleMatches = (pattern: string, path: string) => {
  const re = new RegExp(
    "^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"),
  );
  return re.test(path);
};

/** robots.txt check per origin (cached). Blocked Sources are skipped, never bypassed. */
export function robotsPolicy(fetcher: Fetcher) {
  const cache = new Map<string, Promise<RobotsGroup[]>>();
  return async (url: string): Promise<boolean> => {
    const u = new URL(url);
    let groups = cache.get(u.origin);
    if (!groups) {
      groups = fetcher(`${u.origin}/robots.txt`).then((r) =>
        r.status >= 200 && r.status < 300 ? parseRobots(decodeText(r.body)) : [],
      );
      cache.set(u.origin, groups);
    }
    const gs = await groups;
    const ours = gs.filter((g) => g.agents.some((a) => a !== "*" && ROBOTS_TOKEN.includes(a)));
    const matched = ours.length ? ours : gs.filter((g) => g.agents.includes("*"));
    if (!matched.length) return true;
    const path = u.pathname + u.search;
    let best: { allow: boolean; path: string } | null = null;
    for (const r of matched.flatMap((g) => g.rules)) {
      if (ruleMatches(r.path, path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)))
        best = r;
    }
    return best ? best.allow : true;
  };
}
