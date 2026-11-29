import { extractText, getDocumentProxy } from "unpdf";
import type { BrandId, RawSource, SourceRecord, SourceRecordFile, SourceSyncError } from "@/domain";
import { slackConfig, slackSourceConfig } from "@/lib/env";
import type { Connector, ConnectorLog } from "./types";

type Params = Record<string, string | number | boolean | undefined>;
type SlackResponse = Record<string, unknown> & { ok?: boolean; error?: string; response_metadata?: { next_cursor?: string } };

/** Read-only Slack Web API access: one method call, and authenticated downloads of shared files. */
export interface SlackClient {
  api(method: string, params?: Params): Promise<SlackResponse>;
  download(url: string): Promise<Uint8Array>;
}

export class SlackApiError extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
  ) {
    super(`Slack ${method} failed: ${code}`);
    this.name = "SlackApiError";
  }
}

const NEEDS_HUMAN: Record<string, string> = {
  not_connected: "Set SLACK_BOT_TOKEN to the installed app's bot token.",
  invalid_auth: "Reinstall the Slack app and update SLACK_BOT_TOKEN.",
  not_authed: "Reinstall the Slack app and update SLACK_BOT_TOKEN.",
  token_revoked: "Reinstall the Slack app and update SLACK_BOT_TOKEN.",
  token_expired: "Reinstall the Slack app and update SLACK_BOT_TOKEN.",
  account_inactive: "Reinstall the Slack app and update SLACK_BOT_TOKEN.",
  missing_scope: "Add the scopes in slack/manifest.yml (channels/groups :read and :history, users:read, files:read) and reinstall the app.",
  not_in_channel: "/invite @vibecheck to the channel, or add it to SLACK_SOURCE_EXCLUDE.",
  channel_not_found: "Check the channel still exists, or remove it from SLACK_SOURCE_CHANNELS.",
  file_too_large: "Share a smaller file (max 5 MB) or paste its text.",
};
const RETRY_AFTER_MS = 60_000;

/** Classifies a sync error into something a human (or the scheduler) can act on. */
export function slackSyncError(err: unknown, now: Date = new Date()): SourceSyncError {
  const message = err instanceof Error ? err.message : String(err);
  const code =
    err instanceof SlackApiError
      ? err.code
      : /not connected/i.test(message)
        ? "not_connected"
        : /larger than/i.test(message)
          ? "file_too_large"
          : /Refusing to download/i.test(message)
            ? "untrusted_file_host"
            : "network_error";
  if (NEEDS_HUMAN[code]) return { code, message, retryable: false, action: NEEDS_HUMAN[code] };
  if (code === "untrusted_file_host") return { code, message, retryable: false, action: "Nothing to do: only files hosted on files.slack.com are read." };
  return { code, message, retryable: true, retryAt: new Date(now.getTime() + RETRY_AFTER_MS).toISOString(), action: "Retries automatically on the next sync." };
}

const SLACK_FILE_HOSTS = new Set(["files.slack.com", "files-edu.slack.com", "files-gov.slack.com"]);
const MAX_RETRIES = 3;

/** Slack Web API over fetch with the bot token; retries rate limits, never sends the token outside Slack. */
export function createSlackClient(
  token: string,
  opts: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; maxFileBytes?: number } = {},
): SlackClient {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxFileBytes = opts.maxFileBytes ?? 5 * 1024 * 1024;
  return {
    async api(method, params = {}) {
      const body = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v));
      for (let attempt = 0; ; attempt++) {
        const res = await doFetch(`https://slack.com/api/${method}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
          body,
        });
        if (res.status === 429 && attempt < MAX_RETRIES) {
          await sleep(Math.min(Number(res.headers.get("retry-after") ?? 1), 30) * 1000);
          continue;
        }
        if (!res.ok) throw new SlackApiError(method, `http_${res.status}`);
        const json = (await res.json()) as SlackResponse;
        if (!json.ok) throw new SlackApiError(method, json.error ?? "unknown_error");
        return json;
      }
    },
    async download(url) {
      const u = new URL(url);
      if (u.protocol !== "https:" || !SLACK_FILE_HOSTS.has(u.hostname)) throw new Error(`Refusing to download a Slack file from ${u.hostname}`);
      const res = await doFetch(u, { headers: { Authorization: `Bearer ${token}` }, redirect: "error" });
      if (!res.ok) throw new Error(`Slack file download failed (${res.status})`);
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > maxFileBytes) throw new Error(`Slack file is larger than ${maxFileBytes} bytes`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > maxFileBytes) throw new Error(`Slack file is larger than ${maxFileBytes} bytes`);
      return bytes;
    },
  };
}

export interface SlackChannel {
  id: string;
  name: string;
  isPrivate: boolean;
  /** Only channels the app is a member of can be read. */
  isMember: boolean;
}

/** Channel names or ids to read ("*" = every channel the app can access) minus admin exclusions. */
export interface SlackScope {
  include?: string[];
  exclude?: string[];
}

/** Per channel: the newest top-level message read, and active threads with their newest reply read. */
export interface SlackSyncCursor {
  [key: string]: unknown;
  channels: Record<string, { latest: string; threads: Record<string, string> }>;
}

export interface SlackSyncOptions {
  brand: BrandId;
  scope?: SlackScope;
  cursor?: SlackSyncCursor | null;
  /** Threads with activity in this window are re-checked for new replies on incremental syncs. */
  threadWindowDays?: number;
  now?: () => Date;
  log?: ConnectorLog;
}

export interface SlackSyncResult {
  records: SourceRecord[];
  cursor: SlackSyncCursor;
  /** Channels that were read. */
  channels: SlackChannel[];
  skipped: { channel: string; reason: string }[];
  /** Channels or files that could not be read; their cursor position is kept so the next sync retries them. */
  failed: { item: string; channel?: string; error: SourceSyncError }[];
}

async function paginate<T>(client: SlackClient, method: string, params: Params, key: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    const res = await client.api(method, { ...params, limit: 200, cursor });
    out.push(...((res[key] as T[] | undefined) ?? []));
    cursor = res.response_metadata?.next_cursor || undefined;
  } while (cursor);
  return out;
}

/** Every public and private channel the installed app can see, with whether it can read it. */
export async function listSlackChannels(client: SlackClient): Promise<SlackChannel[]> {
  const raw = await paginate<{ id: string; name: string; is_private?: boolean; is_member?: boolean }>(
    client,
    "conversations.list",
    { types: "public_channel,private_channel", exclude_archived: true },
    "channels",
  );
  return raw.map((c) => ({ id: c.id, name: c.name, isPrivate: Boolean(c.is_private), isMember: Boolean(c.is_member) }));
}

const normalizeChannel = (c: string) => c.trim().replace(/^#/, "").toLowerCase();

export function selectSlackChannels(channels: SlackChannel[], scope: SlackScope = {}) {
  const include = new Set((scope.include?.length ? scope.include : ["*"]).map(normalizeChannel).filter(Boolean));
  const exclude = new Set((scope.exclude ?? []).map(normalizeChannel).filter(Boolean));
  const matches = (set: Set<string>, c: SlackChannel) => set.has(c.id.toLowerCase()) || set.has(c.name.toLowerCase());
  const selected: SlackChannel[] = [];
  const skipped: { channel: string; reason: string }[] = [];
  for (const c of channels) {
    if (!include.has("*") && !matches(include, c)) continue;
    if (matches(exclude, c)) skipped.push({ channel: c.name, reason: "excluded by an admin" });
    else if (!c.isMember) skipped.push({ channel: c.name, reason: "the app is not a member (/invite it to read)" });
    else selected.push(c);
  }
  return { selected, skipped };
}

interface SlackFile {
  id: string;
  name?: string;
  title?: string;
  mimetype?: string;
  filetype?: string;
  size?: number;
  permalink?: string;
  url_private_download?: string;
  url_private?: string;
}

interface SlackMessage {
  ts: string;
  thread_ts?: string;
  reply_count?: number;
  latest_reply?: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  username?: string;
  bot_profile?: { name?: string };
  text?: string;
  files?: SlackFile[];
}

const KEPT_SUBTYPES = new Set([undefined, "thread_broadcast", "file_share", "bot_message", "me_message"]);
const TEXT_FILETYPES = new Set(["text", "markdown", "post", "csv", "json", "html", "yaml", "javascript", "typescript", "css"]);
const MAX_FILE_TEXT = 20_000;
const tsAfter = (a: string, b: string) => Number(a) > Number(b);
const maxTs = (a: string, b: string) => (tsAfter(a, b) ? a : b);

export function slackPermalink(workspaceUrl: string, channel: string, ts: string, threadTs?: string): string {
  const base = `${workspaceUrl.replace(/\/?$/, "/")}archives/${channel}/p${ts.replace(".", "")}`;
  return threadTs && threadTs !== ts ? `${base}?thread_ts=${threadTs}&cid=${channel}` : base;
}

/**
 * Reads every message, thread reply and shared file in the selected channels. Without a cursor it
 * backfills full history; with one it only reads what is newer. It never writes to Slack.
 */
export async function syncSlack(client: SlackClient, opts: SlackSyncOptions): Promise<SlackSyncResult> {
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? (() => {});
  const windowSec = (opts.threadWindowDays ?? 30) * 86_400;
  const fetchedAt = now().toISOString();
  const auth = await client.api("auth.test");
  const workspaceUrl = String(auth.url ?? "https://slack.com/");
  const { selected, skipped } = selectSlackChannels(await listSlackChannels(client), opts.scope);
  for (const s of skipped) log(`Skipped #${s.channel}: ${s.reason}`);

  const failed: SlackSyncResult["failed"] = [];
  let currentChannel: string | undefined;
  const people = new Map<string, string>();
  const personName = async (id: string) => {
    if (!people.has(id)) {
      try {
        const { user } = (await client.api("users.info", { user: id })) as { user?: { name?: string; real_name?: string; profile?: { display_name?: string; real_name?: string } } };
        people.set(id, user?.profile?.display_name || user?.profile?.real_name || user?.real_name || user?.name || id);
      } catch {
        people.set(id, id);
      }
    }
    return people.get(id)!;
  };
  const channelNames = new Map(selected.map((c) => [c.id, c.name]));

  const readable = async (text: string) => {
    let out = text;
    for (const [, id] of text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)) out = out.replace(new RegExp(`<@${id}(?:\\|[^>]*)?>`, "g"), `@${await personName(id)}`);
    return out
      .replace(/<#([A-Z0-9]+)\|([^>]*)>/g, (_, id, name) => `#${name || channelNames.get(id) || id}`)
      .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)")
      .replace(/<(https?:[^>]+)>/g, "$1")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  };

  const fileText = async (f: SlackFile): Promise<string | undefined> => {
    const url = f.url_private_download ?? f.url_private;
    if (!url) return undefined;
    const isPdf = f.mimetype === "application/pdf" || f.filetype === "pdf";
    const isText = f.mimetype?.startsWith("text/") || TEXT_FILETYPES.has(f.filetype ?? "");
    if (!isPdf && !isText) return undefined;
    try {
      const bytes = await client.download(url);
      const text = isPdf
        ? ((await extractText(await getDocumentProxy(bytes), { mergePages: true })).text as string)
        : new TextDecoder().decode(bytes);
      return text.trim().slice(0, MAX_FILE_TEXT) || undefined;
    } catch (err) {
      log(`Could not read file ${f.name ?? f.id}: ${(err as Error).message}`);
      failed.push({ item: `file ${f.name ?? f.id}`, channel: currentChannel, error: slackSyncError(err, now()) });
      return undefined;
    }
  };

  const toRecord = async (channel: SlackChannel, m: SlackMessage, threadId: string): Promise<SourceRecord> => {
    const files: SourceRecordFile[] = [];
    for (const f of m.files ?? []) {
      const text = await fileText(f);
      files.push({ id: f.id, name: f.title || f.name || f.id, mimetype: f.mimetype, permalink: f.permalink, ...(text ? { text } : {}) });
    }
    return {
      brand: opts.brand,
      kind: "slack",
      id: `${channel.id}:${m.ts}`,
      containerId: channel.id,
      containerName: channel.name,
      threadId,
      authorId: m.user ?? m.bot_id ?? "",
      authorName: m.user ? await personName(m.user) : m.bot_profile?.name || m.username || m.bot_id || "unknown",
      postedAt: new Date(Number(m.ts) * 1000).toISOString(),
      permalink: slackPermalink(workspaceUrl, channel.id, m.ts, threadId || undefined),
      text: await readable(m.text ?? ""),
      files,
      status: "unreviewed",
      fetchedAt,
    };
  };
  const keep = (m: SlackMessage) => KEPT_SUBTYPES.has(m.subtype) && Boolean(m.text?.trim() || m.files?.length);

  const records: SourceRecord[] = [];
  const cursor: SlackSyncCursor = { channels: { ...(opts.cursor?.channels ?? {}) } };
  const read: SlackChannel[] = [];
  for (const channel of selected) {
    currentChannel = channel.name;
    const before = records.length;
    try {
      await readChannel(channel);
      read.push(channel);
    } catch (err) {
      records.length = before;
      log(`Could not read #${channel.name}: ${(err as Error).message}`);
      failed.push({ item: `#${channel.name}`, channel: channel.name, error: slackSyncError(err, now()) });
    }
  }
  return { records, cursor, channels: read, skipped, failed };

  async function readChannel(channel: SlackChannel) {
    const prev = opts.cursor?.channels?.[channel.id];
    const messages = await paginate<SlackMessage>(client, "conversations.history", { channel: channel.id, oldest: prev?.latest }, "messages");
    const threads = new Map<string, string | undefined>(Object.entries(prev?.threads ?? {}));
    let latest = prev?.latest ?? "0";
    let count = 0;
    for (const m of messages) {
      latest = maxTs(latest, m.ts);
      const isParent = Boolean(m.reply_count) && (!m.thread_ts || m.thread_ts === m.ts);
      if (isParent && !threads.has(m.ts)) threads.set(m.ts, undefined);
      if (!keep(m)) continue;
      records.push(await toRecord(channel, m, isParent ? m.ts : (m.thread_ts ?? "")));
      count++;
    }
    const seen = new Set(records.map((r) => r.id));
    const nextThreads: Record<string, string> = {};
    for (const [threadTs, oldest] of threads) {
      let newest = oldest ?? threadTs;
      const replies = await paginate<SlackMessage>(client, "conversations.replies", { channel: channel.id, ts: threadTs, oldest }, "messages");
      for (const r of replies) {
        if (r.ts === threadTs || (oldest && !tsAfter(r.ts, oldest))) continue;
        newest = maxTs(newest, r.ts);
        if (!keep(r) || seen.has(`${channel.id}:${r.ts}`)) continue;
        records.push(await toRecord(channel, r, threadTs));
        count++;
      }
      if (Number(now()) / 1000 - Number(newest) < windowSec) nextThreads[threadTs] = newest;
    }
    cursor.channels[channel.id] = { latest, threads: nextThreads };
    log(`Read ${count} message${count === 1 ? "" : "s"} from #${channel.name}${prev ? " (new since last sync)" : ""}`);
  }
}

const formatTime = (iso: string) => iso.slice(0, 16).replace("T", " ") + " UTC";

function recordLines(r: SourceRecord, reply: boolean): string[] {
  const indent = reply ? "  " : "";
  const lines = [`${indent}${reply ? "↳ " : ""}[${formatTime(r.postedAt)}] ${r.authorName}: ${r.text}`.trimEnd()];
  for (const f of r.files) {
    lines.push(`${indent}  [file] ${f.name}${f.mimetype ? ` (${f.mimetype})` : ""}${f.permalink ? ` ${f.permalink}` : ""}`);
    if (f.text) lines.push(...f.text.split("\n").map((l) => `${indent}    ${l}`));
  }
  return lines;
}

/**
 * One RawSource per conversation (a message and its thread replies), cited by the message's
 * permalink. Keeps the most recently active conversations within `maxChars`, in the order they started.
 */
export function slackRecordsToRawSources(brand: BrandId, records: SourceRecord[], opts: { maxChars?: number } = {}): RawSource[] {
  const maxChars = opts.maxChars ?? 200_000;
  const groups = new Map<string, SourceRecord[]>();
  for (const r of records) {
    const key = `${r.containerId}:${r.threadId || r.id.slice(r.containerId.length + 1)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const sources = [...groups.values()].map((group) => {
    group.sort((a, b) => a.postedAt.localeCompare(b.postedAt));
    const parentTs = group[0].threadId || group[0].id.slice(group[0].containerId.length + 1);
    const parent = group.find((r) => r.id === `${r.containerId}:${parentTs}`) ?? group[0];
    const text = [`#${parent.containerName}`, ...group.flatMap((r) => recordLines(r, r !== parent))].join("\n");
    return {
      source: {
        brand,
        kind: "slack" as const,
        url: parent.permalink.split("?")[0],
        fetched_at: group.reduce((m, r) => (r.fetchedAt > m ? r.fetchedAt : m), ""),
        text,
        assets: [],
      } satisfies RawSource,
      first: group[0].postedAt,
      last: group[group.length - 1].postedAt,
    };
  });
  sources.sort((a, b) => b.last.localeCompare(a.last));
  const kept: typeof sources = [];
  let used = 0;
  for (const s of sources) {
    if (used + s.source.text.length > maxChars && kept.length) break;
    kept.push(s);
    used += s.source.text.length;
  }
  return kept.sort((a, b) => a.first.localeCompare(b.first)).map((s) => s.source);
}

/**
 * Slack connector: backfills the channels in scope (target = comma-separated channels, "*" = all
 * accessible; options.exclude = channels to leave out) with the bot token. Read-only.
 */
export function createSlackConnector(client: () => SlackClient = () => createSlackClient(slackConfig().botToken)): Connector {
  return {
    id: "slack",
    kind: "slack",
    label: "Slack",
    available: true,
    async fetch({ brand, target, options }, log) {
      if (!slackConfig().botToken && !options?.client) throw new Error("SLACK_BOT_TOKEN is not set");
      const env = slackSourceConfig();
      const include = target ? target.split(",") : env.include;
      const exclude = Array.isArray(options?.exclude) ? (options.exclude as string[]) : env.exclude;
      const result = await syncSlack((options?.client as SlackClient | undefined) ?? client(), { brand, scope: { include, exclude }, log });
      return slackRecordsToRawSources(brand, result.records);
    },
  };
}

export const slackConnector = createSlackConnector();
