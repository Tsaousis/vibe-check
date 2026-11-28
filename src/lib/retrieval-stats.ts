import type { FilePath, PoliceIssue, RetrievalEvent, Verdict } from "@/domain";

/** MCP tools classified as Brand home reads. */
export const READ_TOOLS = new Set([
  "get_brand",
  "get_skill",
  "get_direction",
  "get_references",
  "ls",
  "cat",
  "grep",
  "search",
]);

export const CLIENT_SCOPES = ["read", "skills", "police", "propose"] as const;

export interface ConnectedClientStats {
  client: string;
  displayName: string;
  scopes: readonly string[];
  noDirectEdit: true;
  reads7d: number;
  readsTotal: number;
  checks7d: number;
  checksTotal: number;
  proposals7d: number;
  proposalsTotal: number;
  totalEvents: number;
  avgScore7d: number | null;
  avgScore: number | null;
  lastActive: string;
  topTools: string[];
}

export type TimelineChipTone = "neutral" | "pass" | "warn" | "fail" | "proposal";

export interface ParsedIssue {
  rule: string;
  path: FilePath | null;
  source: string | null;
  severity: "hard" | "soft" | null;
  fix: string | null;
}

export interface TimelineStep {
  ts: string;
  client: string;
  tool: string;
  args: Record<string, unknown>;
  resultSummary: string;
  score: number | null;
  verdict: Verdict | null;
  issueCount: number;
  issues: ParsedIssue[];
  chipLabel: string;
  chipTone: TimelineChipTone;
}

export interface RetrievalTimeline {
  id: string;
  title: string;
  channel: string | null;
  client: string;
  clientDisplayName: string;
  startedAt: string;
  endedAt: string;
  steps: TimelineStep[];
  initialScore: number | null;
  finalScore: number | null;
  finalVerdict: Verdict | null;
  readCount: number;
  policeCount: number;
}

export interface OffBrandRuleStat {
  rule: string;
  path: FilePath | null;
  source: string | null;
  severity: "hard" | "soft" | null;
  count: number;
  share: number;
  clients: string[];
  lastSeen: string;
}

export interface OffBrandStats {
  windowDays: number;
  totalIssues: number;
  totalChecks: number;
  failedChecks: number;
  needsHumanChecks: number;
  passedChecks: number;
  passRate: number | null;
  rules: OffBrandRuleStat[];
}

export interface ClientsDashboardSummary {
  connectedClientsCount: number;
  activeClients7d: number;
  reads7d: number;
  readsTotal: number;
  checks7d: number;
  checksTotal: number;
  avgScore7d: number | null;
  avgScore: number | null;
  offBrandCaught7d: number;
  totalEvents: number;
}

/** A Retrieval log row as served to the UI: args are scrubbed and the Verdict is resolved server-side. */
export interface RetrievalLogRow extends RetrievalEvent {
  verdict: Verdict | null;
}

export interface ClientsDashboardData {
  summary: ClientsDashboardSummary;
  connectedClients: ConnectedClientStats[];
  timelines: RetrievalTimeline[];
  offBrandStats: OffBrandStats;
  allEvents: RetrievalLogRow[];
  availableClients: string[];
  availableTools: string[];
  /** True when the Brand has more events than were loaded, so totals cover only the latest ones. */
  eventsTruncated: boolean;
}

const KNOWN_CLIENT_LABELS: Record<string, string> = {
  "claude-desktop": "Claude Desktop",
  "claude-code": "Claude Code",
  cursor: "Cursor",
  "mcp-smoke": "MCP Smoke",
  n8n: "n8n",
  studio: "Studio",
  web: "Web UI",
  human: "Human",
};

export function formatClientName(client: string): string {
  const key = client.trim().toLowerCase();
  if (Object.hasOwn(KNOWN_CLIENT_LABELS, key)) return KNOWN_CLIENT_LABELS[key];
  if (key.includes("claude") && key.includes("desktop")) return "Claude Desktop";
  if (key.includes("claude") && key.includes("code")) return "Claude Code";
  if (key.includes("cursor")) return "Cursor";
  return client;
}

export function formatBrandDisplayName(brandSlug: string, readmeContent?: string | null): string {
  if (readmeContent) {
    const heading = readmeContent.match(/^#\s+([^\n]+)/m)?.[1]?.trim();
    if (heading) {
      const cleaned = heading.replace(/\s+[—–-]\s+Brand\s+home$/i, "").trim();
      if (cleaned && cleaned.length <= 48) return cleaned;
    }
  }
  return brandSlug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function toTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function isValidScore(score: unknown): score is number {
  return typeof score === "number" && Number.isFinite(score);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeClient(client: string | null | undefined): string {
  return (client ?? "").trim() || "unknown";
}

/** Tool args safe to show on the public Clients page; drafts, media and scene specs are never echoed back. */
const PUBLIC_ARG_KEYS = new Set([
  "channel",
  "kind",
  "path",
  "query",
  "pattern",
  "goal",
  "k",
  "title",
  "outputTitle",
  "topic",
  "rule",
  "outputId",
  "output_id",
  "sessionId",
  "session_id",
  "runId",
  "run_id",
  "attempt",
  "trigger",
  "action",
  "url",
]);
const MAX_PUBLIC_ARG_CHARS = 120;

/** Keeps only small, whitelisted tool args; local file paths are reduced to their file name. */
export function scrubEventArgs(args: unknown): Record<string, unknown> {
  if (!isRecord(args)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (!PUBLIC_ARG_KEYS.has(key)) continue;
    if (typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    } else if (typeof value === "string") {
      let v = value.trim();
      if (key === "path" && /^(?:\/|~|[a-z]:[\\/])/i.test(v)) v = v.split(/[\\/]/).pop() ?? "";
      if (key === "url") v = v.replace(/[?#].*$/, "");
      out[key] = v.length > MAX_PUBLIC_ARG_CHARS ? `${v.slice(0, MAX_PUBLIC_ARG_CHARS - 1)}…` : v;
    }
  }
  return out;
}

function normalizeIssueObject(raw: unknown): ParsedIssue | null {
  if (!isRecord(raw)) return null;
  const ruleVal = raw.rule ?? raw.title ?? raw.message ?? raw.label;
  if (typeof ruleVal !== "string" || !ruleVal.trim()) return null;
  const sev = raw.severity === "hard" || raw.severity === "soft" ? raw.severity : null;
  return {
    rule: cleanRuleText(ruleVal),
    path: typeof raw.path === "string" && raw.path.trim() ? raw.path.trim() : null,
    source: typeof raw.source === "string" && raw.source.trim() ? raw.source.trim() : null,
    severity: sev,
    fix: typeof raw.fix === "string" && raw.fix.trim() ? raw.fix.trim() : null,
  };
}

function cleanRuleText(raw: string): string {
  return raw
    .replace(/^[-*•]\s*/, "")
    .replace(/^(?:rule|issue|violation)\s*:\s*/i, "")
    .replace(/^\[?(hard|soft)\]?\s*[:\-–]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseIssueSegment(segment: string): ParsedIssue | null {
  let working = segment.trim();
  if (!working) return null;

  let severity: "hard" | "soft" | null = null;
  const sevPrefix = working.match(/^\[?(hard|soft)\]?\s*[:\-–]\s*/i);
  if (sevPrefix) {
    severity = sevPrefix[1].toLowerCase() as "hard" | "soft";
    working = working.slice(sevPrefix[0].length).trim();
  } else {
    const sevInline = working.match(/\((hard|soft)\)/i);
    if (sevInline) {
      severity = sevInline[1].toLowerCase() as "hard" | "soft";
      working = working.replace(sevInline[0], "").trim();
    }
  }

  let source: string | null = null;
  const srcMatch = working.match(/\[src:\s*([^\]]+)\]/i);
  if (srcMatch) {
    source = srcMatch[1].trim();
    working = working.replace(srcMatch[0], "").trim();
  }

  let path: string | null = null;
  const pathMatch = working.match(/\[([a-z0-9_./-]+\.md)\]/i) ?? working.match(/\(([a-z0-9_./-]+\.md)\)/i);
  if (pathMatch) {
    path = pathMatch[1].trim();
    working = working.replace(pathMatch[0], "").trim();
  }

  let fix: string | null = null;
  const fixMatch = working.match(/\s*(?:→|->|fix:)\s*(.+)$/i);
  if (fixMatch) {
    fix = fixMatch[1].trim();
    working = working.slice(0, fixMatch.index).trim();
  }

  const rule = cleanRuleText(working);
  if (!rule || /^(pass|ok|none|0 issues?|no issues?)$/i.test(rule)) return null;
  return { rule, path, source, severity, fix };
}

/**
 * Extracts reported off-brand issues from a `brand_police` RetrievalEvent's server-written `resultSummary`
 * (tool `args` are caller input and never trusted). Supports:
 * 1. JSON `resultSummary` ({ issues } or an issue array)
 * 2. Semicolon/pipe-delimited issue lists (see `formatPoliceSummary`)
 * 3. `rule:` patterns
 * Count-only summaries ("fail 55: 1 hard, 0 soft") yield no issues.
 */
export function parsePoliceIssues(event: RetrievalEvent): ParsedIssue[] {
  if (event.tool !== "brand_police") return [];

  const fromStructured: ParsedIssue[] = [];
  const collectArray = (arr: unknown) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (typeof item === "string") {
        const parsed = parseIssueSegment(item);
        if (parsed) fromStructured.push(parsed);
      } else {
        const parsed = normalizeIssueObject(item);
        if (parsed) fromStructured.push(parsed);
      }
    }
  };

  const summary = (event.resultSummary || "").trim();
  if (summary.startsWith("{") || summary.startsWith("[")) {
    try {
      const parsedJson = JSON.parse(summary) as unknown;
      if (Array.isArray(parsedJson)) {
        collectArray(parsedJson);
      } else if (isRecord(parsedJson)) {
        collectArray(parsedJson.issues);
        if (isRecord(parsedJson.result)) collectArray(parsedJson.result.issues);
      }
    } catch {
      // Fall through to text parsing.
    }
  }

  if (fromStructured.length > 0) return fromStructured;
  if (!summary) return [];

  // Look for explicit `issues:` section first
  const issuesSectionMatch = summary.match(/\bissues?\s*:\s*(.+)$/is);
  const candidateText = issuesSectionMatch
    ? issuesSectionMatch[1]
    : /^(?:fail|needs_human|needs human)\b[^:]*:\s*(.+)$/is.exec(summary)?.[1] ?? "";

  if (candidateText && !COUNT_ONLY_ISSUES.test(candidateText.trim())) {
    const parts = candidateText
      .split(/\s*(?:;|\||\n)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsed = parts.map(parseIssueSegment).filter((x): x is ParsedIssue => x !== null);
    if (parsed.length > 0) return parsed;
  }

  // Fallback: scan for explicit `rule:` tokens anywhere in resultSummary
  const ruleMatches = [...summary.matchAll(/\brule\s*:\s*([^;|\n]+)/gi)];
  if (ruleMatches.length > 0) {
    return ruleMatches
      .map((m) => parseIssueSegment(m[1]))
      .filter((x): x is ParsedIssue => x !== null);
  }

  return [];
}

const COUNT_ONLY_ISSUES = /^\d+\s+hard,\s*\d+\s+soft\.?$/i;
const LEADING_VERDICT = /^\s*(pass(?:ed)?|needs[_ ]human|fail(?:ed)?)\b/i;

export function inferVerdict(event: RetrievalEvent, issues: ParsedIssue[]): Verdict | null {
  if (event.tool !== "brand_police") return null;
  const summary = (event.resultSummary || "").toLowerCase();
  if (summary.startsWith("{")) {
    try {
      const parsed = JSON.parse(event.resultSummary) as Partial<{ verdict: string }>;
      if (parsed.verdict === "pass" || parsed.verdict === "needs_human" || parsed.verdict === "fail") {
        return parsed.verdict;
      }
    } catch {
      // Ignore invalid JSON.
    }
  }
  const leading = LEADING_VERDICT.exec(summary)?.[1];
  if (leading) {
    if (leading.startsWith("pass")) return "pass";
    if (leading.startsWith("needs")) return "needs_human";
    return "fail";
  }
  if (issues.some((i) => i.severity === "hard")) return "fail";
  if (isValidScore(event.score)) {
    if (event.score >= 80) return "pass";
    if (event.score >= 60) return "needs_human";
    return "fail";
  }
  return null;
}

/**
 * Aggregates Connected Client Agent statistics from ClickHouse Retrieval log events.
 */
export function computeConnectedClients(
  events: RetrievalEvent[],
  opts: { now?: Date; windowDays?: number } = {},
): ConnectedClientStats[] {
  const nowMs = (opts.now ?? new Date()).getTime();
  const windowDays = opts.windowDays ?? 7;
  const cutoffMs = nowMs - windowDays * 24 * 60 * 60 * 1000;

  interface Acc {
    client: string;
    reads7d: number;
    readsTotal: number;
    checks7d: number;
    checksTotal: number;
    proposals7d: number;
    proposalsTotal: number;
    totalEvents: number;
    scores7d: number[];
    scoresAll: number[];
    lastActive: string;
    lastActiveMs: number;
    toolCounts: Map<string, number>;
  }

  const byClient = new Map<string, Acc>();

  for (const ev of events) {
    const client = normalizeClient(ev.client);
    const tsMs = toTimestampMs(ev.ts);
    const inWindow = tsMs >= cutoffMs;

    let acc = byClient.get(client);
    if (!acc) {
      acc = {
        client,
        reads7d: 0,
        readsTotal: 0,
        checks7d: 0,
        checksTotal: 0,
        proposals7d: 0,
        proposalsTotal: 0,
        totalEvents: 0,
        scores7d: [],
        scoresAll: [],
        lastActive: ev.ts,
        lastActiveMs: tsMs,
        toolCounts: new Map(),
      };
      byClient.set(client, acc);
    }

    acc.totalEvents += 1;
    acc.toolCounts.set(ev.tool, (acc.toolCounts.get(ev.tool) ?? 0) + 1);
    if (tsMs > acc.lastActiveMs) {
      acc.lastActiveMs = tsMs;
      acc.lastActive = ev.ts;
    }

    if (READ_TOOLS.has(ev.tool)) {
      acc.readsTotal += 1;
      if (inWindow) acc.reads7d += 1;
    } else if (ev.tool === "brand_police") {
      acc.checksTotal += 1;
      if (inWindow) acc.checks7d += 1;
      if (isValidScore(ev.score)) {
        acc.scoresAll.push(ev.score);
        if (inWindow) acc.scores7d.push(ev.score);
      }
    } else if (ev.tool === "propose_change") {
      acc.proposalsTotal += 1;
      if (inWindow) acc.proposals7d += 1;
    }
  }

  const avg = (nums: number[]): number | null =>
    nums.length === 0 ? null : Math.round(nums.reduce((sum, n) => sum + n, 0) / nums.length);

  return [...byClient.values()]
    .map((acc) => ({
      client: acc.client,
      displayName: formatClientName(acc.client),
      scopes: CLIENT_SCOPES,
      noDirectEdit: true as const,
      reads7d: acc.reads7d,
      readsTotal: acc.readsTotal,
      checks7d: acc.checks7d,
      checksTotal: acc.checksTotal,
      proposals7d: acc.proposals7d,
      proposalsTotal: acc.proposalsTotal,
      totalEvents: acc.totalEvents,
      avgScore7d: avg(acc.scores7d),
      avgScore: avg(acc.scoresAll),
      lastActive: acc.lastActive,
      topTools: [...acc.toolCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 4)
        .map(([tool]) => tool),
    }))
    .sort((a, b) => toTimestampMs(b.lastActive) - toTimestampMs(a.lastActive) || b.reads7d - a.reads7d);
}

function getExplicitSessionKey(args: Record<string, unknown>): string | null {
  for (const key of ["outputId", "output_id", "sessionId", "session_id", "runId", "run_id", "piece", "output"]) {
    const v = args[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function isHumanFollowUpEvent(ev: RetrievalEvent): boolean {
  const tool = ev.tool.toLowerCase();
  const client = ev.client.toLowerCase();
  if (tool === "studio_keep" || tool === "human_keep" || tool === "keep_this") return true;
  if (tool === "propose_change" && (client === "studio" || client === "human" || client === "web")) return true;
  if (tool === "propose_change" && isRecord(ev.args) && (ev.args.trigger === "studio" || ev.args.action === "keep")) {
    return true;
  }
  return false;
}

function formatStepChip(ev: RetrievalEvent, verdict: Verdict | null, issues: ParsedIssue[]): { label: string; tone: TimelineChipTone } {
  const args = isRecord(ev.args) ? ev.args : {};
  const tool = ev.tool;

  if (tool === "get_brand") return { label: "get_brand", tone: "neutral" };
  if (tool === "get_direction") return { label: "get_direction", tone: "neutral" };
  if (tool === "get_skill") {
    const channel = typeof args.channel === "string" && args.channel ? args.channel : "";
    return { label: channel ? `get_skill(${channel})` : "get_skill", tone: "neutral" };
  }
  if (tool === "get_references") {
    return { label: "get_references", tone: "neutral" };
  }
  if (tool === "cat") {
    const p = typeof args.path === "string" ? args.path.split("/").pop() : "";
    return { label: p ? `cat(${p})` : "cat", tone: "neutral" };
  }
  if (tool === "search") {
    const q = typeof args.query === "string" ? args.query.slice(0, 18) : "";
    return { label: q ? `search("${q}")` : "search", tone: "neutral" };
  }
  if (tool === "grep") {
    const pat = typeof args.pattern === "string" ? args.pattern.slice(0, 16) : "";
    return { label: pat ? `grep(${pat})` : "grep", tone: "neutral" };
  }
  if (tool === "brand_police") {
    const scoreText = isValidScore(ev.score) ? ` ${Math.round(ev.score)}` : "";
    const issueCount = issues.length;
    if (verdict === "pass") {
      return { label: `brand_police${scoreText} ✓`, tone: "pass" };
    }
    if (verdict === "needs_human") {
      return { label: `brand_police${scoreText}${issueCount > 0 ? ` !${issueCount}` : " ?"}`, tone: "warn" };
    }
    return { label: `brand_police${scoreText}${issueCount > 0 ? ` ✗${issueCount}` : " ✗"}`, tone: "fail" };
  }
  if (isHumanFollowUpEvent(ev)) {
    return { label: "human keep → rule", tone: "proposal" };
  }
  if (tool === "propose_change") {
    return { label: "propose_change", tone: "proposal" };
  }
  return { label: tool, tone: "neutral" };
}

function inferChannel(steps: TimelineStep[]): string | null {
  for (const s of steps) {
    if (s.tool === "get_skill" && typeof s.args.channel === "string" && s.args.channel.trim()) {
      return s.args.channel.trim().toLowerCase();
    }
    if (s.tool === "brand_police" && typeof s.args.kind === "string" && s.args.kind.trim()) {
      return s.args.kind.trim().toLowerCase();
    }
  }
  for (const s of steps) {
    const goal = typeof s.args.goal === "string" ? s.args.goal.toLowerCase() : "";
    if (goal.includes("tiktok")) return "tiktok";
    if (goal.includes("linkedin")) return "linkedin";
    if (goal.includes("instagram")) return "instagram";
  }
  return null;
}

function formatChannelLabel(channel: string | null): string {
  if (!channel) return "Output";
  if (channel === "tiktok") return "TikTok";
  if (channel === "linkedin") return "LinkedIn";
  if (channel === "instagram") return "Instagram";
  return channel.charAt(0).toUpperCase() + channel.slice(1);
}

function inferTimelineTitle(steps: TimelineStep[], channel: string | null): string {
  for (const s of steps) {
    for (const key of ["title", "outputTitle", "piece", "output", "goal", "topic"]) {
      const val = s.args[key];
      if (typeof val === "string" && val.trim() && !/^[a-z0-9_-]{12,}$/i.test(val.trim())) {
        const cleaned = val.trim();
        return cleaned.length > 68 ? `${cleaned.slice(0, 65)}…` : cleaned;
      }
    }
  }
  const channelLabel = formatChannelLabel(channel);
  const searchStep = steps.find((s) => s.tool === "search" && typeof s.args.query === "string" && s.args.query.trim());
  if (searchStep) {
    return `${channelLabel} — ${String(searchStep.args.query).trim()}`;
  }
  if (steps.some((s) => s.tool === "brand_police")) {
    return `${channelLabel} output`;
  }
  return `${channelLabel === "Output" ? "Brand" : channelLabel} read session`;
}

/**
 * Groups Retrieval log events into chronological output timelines ("what shaped <Output>").
 * Timelines are returned newest-first; steps inside each timeline are chronological (oldest-first).
 */
export function groupRetrievalTimelines(
  events: RetrievalEvent[],
  opts: { windowMs?: number } = {},
): RetrievalTimeline[] {
  if (events.length === 0) return [];
  const windowMs = opts.windowMs ?? 20 * 60 * 1000;

  const chronological = [...events].sort((a, b) => toTimestampMs(a.ts) - toTimestampMs(b.ts));

  interface Group {
    client: string;
    explicitKey: string | null;
    events: RetrievalEvent[];
    lastTsMs: number;
    hasPassingPolice: boolean;
    hasGetBrand: boolean;
  }

  const groups: Group[] = [];
  const byExplicitKey = new Map<string, Group>();

  for (const ev of chronological) {
    const tsMs = toTimestampMs(ev.ts);
    const client = normalizeClient(ev.client);
    const args = isRecord(ev.args) ? ev.args : {};
    const explicitKey = getExplicitSessionKey(args);

    if (explicitKey && byExplicitKey.has(explicitKey)) {
      const target = byExplicitKey.get(explicitKey)!;
      target.events.push(ev);
      target.lastTsMs = tsMs;
      if (ev.tool === "brand_police") {
        const issues = parsePoliceIssues(ev);
        if (inferVerdict(ev, issues) === "pass") target.hasPassingPolice = true;
      }
      continue;
    }

    // Attach follow-up human/studio "keep → rule" events to the most recently active group within 10 minutes
    if (!explicitKey && isHumanFollowUpEvent(ev) && groups.length > 0) {
      const latest = groups.reduce((a, b) => (b.lastTsMs >= a.lastTsMs ? b : a));
      if (tsMs - latest.lastTsMs <= Math.min(windowMs, 10 * 60 * 1000)) {
        latest.events.push(ev);
        latest.lastTsMs = tsMs;
        continue;
      }
    }

    // Find the most recent open group for this client within the session window
    let candidate: Group | undefined;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (g.client === client && !g.explicitKey && tsMs - g.lastTsMs <= windowMs) {
        candidate = g;
        break;
      }
    }

    // `get_brand` is called first for every piece: a second one (or one after a passing check) starts a new timeline
    if (candidate && !(ev.tool === "get_brand" && (candidate.hasPassingPolice || candidate.hasGetBrand))) {
      candidate.events.push(ev);
      candidate.lastTsMs = tsMs;
      if (ev.tool === "get_brand") candidate.hasGetBrand = true;
      if (ev.tool === "brand_police") {
        const issues = parsePoliceIssues(ev);
        if (inferVerdict(ev, issues) === "pass") candidate.hasPassingPolice = true;
      }
    } else {
      const issues = parsePoliceIssues(ev);
      const group: Group = {
        client,
        explicitKey,
        events: [ev],
        lastTsMs: tsMs,
        hasPassingPolice: ev.tool === "brand_police" && inferVerdict(ev, issues) === "pass",
        hasGetBrand: ev.tool === "get_brand",
      };
      groups.push(group);
      if (explicitKey) byExplicitKey.set(explicitKey, group);
    }
  }

  return groups
    .map((g, idx) => {
      const steps: TimelineStep[] = g.events.map((ev) => {
        const issues = parsePoliceIssues(ev);
        const verdict = inferVerdict(ev, issues);
        const chip = formatStepChip(ev, verdict, issues);
        return {
          ts: ev.ts,
          client: normalizeClient(ev.client),
          tool: ev.tool,
          args: isRecord(ev.args) ? ev.args : {},
          resultSummary: ev.resultSummary,
          score: isValidScore(ev.score) ? ev.score : null,
          verdict,
          issueCount: issues.length,
          issues,
          chipLabel: chip.label,
          chipTone: chip.tone,
        };
      });

      const channel = inferChannel(steps);
      const policeSteps = steps.filter((s) => s.tool === "brand_police");
      const scoredPolice = policeSteps.filter((s) => s.score !== null);
      const initialScore = scoredPolice.length > 0 ? scoredPolice[0].score : null;
      const finalScore = scoredPolice.length > 0 ? scoredPolice[scoredPolice.length - 1].score : null;
      const finalVerdict = policeSteps.length > 0 ? policeSteps[policeSteps.length - 1].verdict : null;
      const primaryClient =
        steps.find((s) => !["studio", "human", "web"].includes(s.client.toLowerCase()))?.client ?? g.client;
      const title = inferTimelineTitle(steps, channel);
      for (const step of steps) step.args = scrubEventArgs(step.args);

      return {
        id: `${primaryClient}-${g.events[0].ts}-${idx}`,
        title,
        channel,
        client: primaryClient,
        clientDisplayName: formatClientName(primaryClient),
        startedAt: steps[0].ts,
        endedAt: steps[steps.length - 1].ts,
        steps,
        initialScore,
        finalScore,
        finalVerdict,
        readCount: steps.filter((s) => READ_TOOLS.has(s.tool)).length,
        policeCount: policeSteps.length,
      };
    })
    .sort((a, b) => toTimestampMs(b.endedAt) - toTimestampMs(a.endedAt));
}

/**
 * Aggregates off-brand issues caught by `brand_police` in the last N days (default 7),
 * grouped by Rule and sorted descending by count for the bar chart.
 */
export function computeOffBrandStats(
  events: RetrievalEvent[],
  opts: { now?: Date; windowDays?: number } = {},
): OffBrandStats {
  const nowMs = (opts.now ?? new Date()).getTime();
  const windowDays = opts.windowDays ?? 7;
  const cutoffMs = nowMs - windowDays * 24 * 60 * 60 * 1000;

  const policeEvents = events.filter((ev) => ev.tool === "brand_police" && toTimestampMs(ev.ts) >= cutoffMs);

  let failedChecks = 0;
  let needsHumanChecks = 0;
  let passedChecks = 0;

  interface RuleAcc {
    rule: string;
    path: FilePath | null;
    source: string | null;
    severity: "hard" | "soft" | null;
    count: number;
    clients: Set<string>;
    lastSeen: string;
    lastSeenMs: number;
  }

  const byRule = new Map<string, RuleAcc>();
  let totalIssues = 0;

  for (const ev of policeEvents) {
    const issues = parsePoliceIssues(ev);
    const verdict = inferVerdict(ev, issues);
    if (verdict === "fail") failedChecks += 1;
    else if (verdict === "needs_human") needsHumanChecks += 1;
    else if (verdict === "pass") passedChecks += 1;

    const tsMs = toTimestampMs(ev.ts);
    for (const issue of issues) {
      totalIssues += 1;
      const key = issue.rule.toLowerCase();
      let acc = byRule.get(key);
      if (!acc) {
        acc = {
          rule: issue.rule,
          path: issue.path,
          source: issue.source,
          severity: issue.severity,
          count: 0,
          clients: new Set(),
          lastSeen: ev.ts,
          lastSeenMs: tsMs,
        };
        byRule.set(key, acc);
      }
      acc.count += 1;
      acc.clients.add(normalizeClient(ev.client));
      if (!acc.path && issue.path) acc.path = issue.path;
      if (!acc.source && issue.source) acc.source = issue.source;
      if (issue.severity === "hard" || (!acc.severity && issue.severity)) {
        acc.severity = issue.severity;
      }
      if (tsMs > acc.lastSeenMs) {
        acc.lastSeenMs = tsMs;
        acc.lastSeen = ev.ts;
      }
    }
  }

  const rules: OffBrandRuleStat[] = [...byRule.values()]
    .map((acc) => ({
      rule: acc.rule,
      path: acc.path,
      source: acc.source,
      severity: acc.severity,
      count: acc.count,
      share: totalIssues > 0 ? Math.round((acc.count / totalIssues) * 100) : 0,
      clients: [...acc.clients].sort(),
      lastSeen: acc.lastSeen,
    }))
    .sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule));

  const totalChecks = policeEvents.length;
  const passRate = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : null;

  return {
    windowDays,
    totalIssues,
    totalChecks,
    failedChecks,
    needsHumanChecks,
    passedChecks,
    passRate,
    rules,
  };
}

/** Builds the complete Clients dashboard payload from raw ClickHouse Retrieval log events. */
export function buildClientsDashboardData(
  events: RetrievalEvent[],
  opts: { now?: Date; windowDays?: number; timelineWindowMs?: number; truncated?: boolean } = {},
): ClientsDashboardData {
  const now = opts.now ?? new Date();
  const windowDays = opts.windowDays ?? 7;

  const connectedClients = computeConnectedClients(events, { now, windowDays });
  const timelines = groupRetrievalTimelines(events, { windowMs: opts.timelineWindowMs });
  const offBrandStats = computeOffBrandStats(events, { now, windowDays });

  const allEvents: RetrievalLogRow[] = [...events]
    .sort((a, b) => toTimestampMs(b.ts) - toTimestampMs(a.ts))
    .map((ev) => ({
      ...ev,
      client: normalizeClient(ev.client),
      args: scrubEventArgs(ev.args),
      verdict: inferVerdict(ev, parsePoliceIssues(ev)),
    }));
  const cutoffMs = now.getTime() - windowDays * 24 * 60 * 60 * 1000;

  const policeScores7d: number[] = [];
  const policeScoresAll: number[] = [];
  for (const ev of events) {
    if (ev.tool === "brand_police" && isValidScore(ev.score)) {
      policeScoresAll.push(ev.score);
      if (toTimestampMs(ev.ts) >= cutoffMs) policeScores7d.push(ev.score);
    }
  }

  const avg = (nums: number[]) =>
    nums.length === 0 ? null : Math.round(nums.reduce((s, n) => s + n, 0) / nums.length);

  const summary: ClientsDashboardSummary = {
    connectedClientsCount: connectedClients.length,
    activeClients7d: connectedClients.filter((c) => c.reads7d > 0 || c.checks7d > 0 || c.proposals7d > 0).length,
    reads7d: connectedClients.reduce((sum, c) => sum + c.reads7d, 0),
    readsTotal: connectedClients.reduce((sum, c) => sum + c.readsTotal, 0),
    checks7d: connectedClients.reduce((sum, c) => sum + c.checks7d, 0),
    checksTotal: connectedClients.reduce((sum, c) => sum + c.checksTotal, 0),
    avgScore7d: avg(policeScores7d),
    avgScore: avg(policeScoresAll),
    offBrandCaught7d: offBrandStats.totalIssues,
    totalEvents: events.length,
  };

  const availableClients = [...new Set(allEvents.map((e) => e.client).filter(Boolean))].sort();
  const availableTools = [...new Set(allEvents.map((e) => e.tool).filter(Boolean))].sort();

  return {
    summary,
    connectedClients,
    timelines,
    offBrandStats,
    allEvents,
    availableClients,
    availableTools,
    eventsTruncated: opts.truncated ?? false,
  };
}

/** Helper to serialize a PoliceIssue list cleanly into a `brand_police` resultSummary string. */
export function formatPoliceSummary(verdict: Verdict, score: number, issues: PoliceIssue[]): string {
  if (issues.length === 0) return `${verdict} (${score}) · 0 issues`;
  const parts = issues.map((i) => `${i.severity}: ${i.rule} [${i.path}] [src: ${i.source}]`);
  return `${verdict} (${score}) · ${issues.length} ${issues.length === 1 ? "issue" : "issues"}: ${parts.join("; ")}`;
}
