import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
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

export function httpFetcher({ timeoutMs = 10_000, maxBytes = 5_000_000, userAgent = USER_AGENT }: HttpFetcherOptions = {}): Fetcher {
  return async (url) => {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": userAgent, accept: "text/html,text/css,image/*,*/*;q=0.8" },
      });
      const buf = new Uint8Array(await res.arrayBuffer());
      return {
        url,
        finalUrl: res.url || url,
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

/** Replays a directory written by `recordingFetcher`. Unknown URLs answer 404. */
export function fixtureFetcher(dir: string): Fetcher {
  let index: Promise<Map<string, FixtureEntry>> | null = null;
  const load = () =>
    (index ??= readFile(join(dir, "index.json"), "utf8").then(
      (t) => new Map((JSON.parse(t) as FixtureEntry[]).map((e) => [e.url, e])),
    ));
  return async (url) => {
    const e = (await load()).get(url);
    if (!e) return { url, finalUrl: url, status: 404, contentType: "", body: new Uint8Array() };
    const body = e.file ? new Uint8Array(gunzipSync(await readFile(join(dir, e.file)))) : new Uint8Array();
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
