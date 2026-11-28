"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Verdict } from "@/domain";
import type { ClientsDashboardData, RetrievalTimeline, TimelineChipTone } from "@/lib/retrieval-stats";
import { ClaudeConsentModal } from "./claude-consent-modal";

interface ClientsDashboardProps {
  brand: string;
  brandName: string;
  mcpUrl: string;
  /** Tools the MCP endpoint currently exposes, shown on the consent screen. */
  mcpTools: string[];
  initialData: ClientsDashboardData;
  initialGeneratedAt: string;
  initialOpenConsent?: boolean;
}

interface ClientsApiResponse {
  brand: string;
  brandName: string;
  mcpUrl: string;
  generatedAt: string;
  dashboard: ClientsDashboardData;
}

interface TimeFormat {
  relative(iso: string): string;
  clock(iso: string): string;
  dateTime(iso: string): string;
}

const noopSubscribe = () => () => {};

/** False during SSR and hydration, true afterwards; locale/timezone formatting waits for it. */
function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

function makeTimeFormat(nowMs: number, hydrated: boolean): TimeFormat {
  const parse = (iso: string) => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
  };
  // Before hydration render a fixed UTC string so server and browser markup match.
  const utc = (ms: number, from: number, to: number) => new Date(ms).toISOString().slice(from, to).replace("T", " ");
  return {
    relative(iso) {
      const ms = parse(iso);
      if (ms === null) return "—";
      const diffSec = Math.max(0, Math.round((nowMs - ms) / 1000));
      if (diffSec < 45) return "just now";
      const diffMin = Math.round(diffSec / 60);
      if (diffMin < 60) return `${diffMin}m ago`;
      const diffHr = Math.round(diffMin / 60);
      if (diffHr < 24) return `${diffHr}h ago`;
      const diffDay = Math.round(diffHr / 24);
      if (diffDay < 30) return `${diffDay}d ago`;
      return hydrated ? new Date(ms).toLocaleDateString() : utc(ms, 0, 10);
    },
    clock(iso) {
      const ms = parse(iso);
      if (ms === null) return "—";
      if (!hydrated) return `${utc(ms, 11, 19)} UTC`;
      return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    },
    dateTime(iso) {
      const ms = parse(iso);
      if (ms === null) return "—";
      if (!hydrated) return `${utc(ms, 0, 19)} UTC`;
      return new Date(ms).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    },
  };
}

function scoreBadgeClass(score: number | null, verdict?: Verdict | null): string {
  if (verdict === "fail" || (score !== null && score < 60)) {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  if (verdict === "needs_human" || (score !== null && score < 80)) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (verdict === "pass" || (score !== null && score >= 80)) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  return "border-neutral-200 bg-neutral-50 text-neutral-600";
}

function chipToneClass(tone: TimelineChipTone): string {
  switch (tone) {
    case "pass":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "warn":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "fail":
      return "border-rose-200 bg-rose-50 text-rose-800";
    case "proposal":
      return "border-neutral-900 bg-neutral-900 text-white";
    default:
      return "border-neutral-200 bg-neutral-50 text-neutral-700";
  }
}

function formatArgsCompact(args: Record<string, unknown>): string {
  const entries = Object.entries(args).filter(([k]) => k !== "issues" && k !== "outputId");
  if (entries.length === 0) return "—";
  const str = entries
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ");
  return str.length > 96 ? `${str.slice(0, 93)}…` : str;
}

export function ClientsDashboard({
  brand,
  brandName,
  mcpUrl: initialMcpUrl,
  mcpTools,
  initialData,
  initialGeneratedAt,
  initialOpenConsent = false,
}: ClientsDashboardProps) {
  const [data, setData] = useState<ClientsDashboardData>(initialData);
  const [mcpUrl, setMcpUrl] = useState<string>(initialMcpUrl);
  const [lastUpdated, setLastUpdated] = useState<string>(initialGeneratedAt);
  // Re-sync when the server sends a newer payload (e.g. after router.refresh()).
  const [serverProps, setServerProps] = useState({ initialData, initialMcpUrl, initialGeneratedAt });
  if (
    serverProps.initialData !== initialData ||
    serverProps.initialMcpUrl !== initialMcpUrl ||
    serverProps.initialGeneratedAt !== initialGeneratedAt
  ) {
    setServerProps({ initialData, initialMcpUrl, initialGeneratedAt });
    setData(initialData);
    setMcpUrl(initialMcpUrl);
    setLastUpdated(initialGeneratedAt);
  }
  const hydrated = useHydrated();
  const [clockMs, setClockMs] = useState<number | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => setClockMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const nowMs = Math.max(clockMs ?? 0, Date.parse(lastUpdated) || 0);
  const fmt = useMemo(() => makeTimeFormat(nowMs, hydrated), [nowMs, hydrated]);
  // Only the newest request may write dashboard state; older in-flight polls are aborted.
  const requestRef = useRef<AbortController | null>(null);
  const startRequest = useCallback(() => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    return controller;
  }, []);
  useEffect(() => () => requestRef.current?.abort(), []);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [consentOpen, setConsentOpen] = useState<boolean>(initialOpenConsent);

  // Retrieval log state
  const [logView, setLogView] = useState<"timelines" | "events">("timelines");
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Set<string>>(() =>
    initialData.timelines[0] ? new Set([initialData.timelines[0].id]) : new Set(),
  );
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [toolFilter, setToolFilter] = useState<string>("all");

  const refresh = useCallback(async () => {
    const controller = startRequest();
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/clients`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Refresh failed (HTTP ${res.status})`);
      const json = (await res.json()) as ClientsApiResponse;
      if (controller.signal.aborted) return;
      setData(json.dashboard);
      setMcpUrl(json.mcpUrl);
      setLastUpdated(json.generatedAt);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError((err as Error).message || "Could not refresh Retrieval log");
    } finally {
      if (requestRef.current === controller) setRefreshing(false);
    }
  }, [brand, startRequest]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void refresh();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, refresh]);

  const handleSeedDemo = async () => {
    const controller = startRequest();
    setRefreshing(false);
    setSeeding(true);
    setError(null);
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/clients/seed-demo`, {
        method: "POST",
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Sample seed failed (HTTP ${res.status})`);
      }
      const json = (await res.json()) as ClientsApiResponse;
      if (controller.signal.aborted) return;
      setData(json.dashboard);
      setLastUpdated(json.generatedAt);
      if (json.dashboard.timelines[0]) {
        setExpandedTimelineIds(new Set([json.dashboard.timelines[0].id]));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError((err as Error).message || "Could not log sample session");
    } finally {
      setSeeding(false);
    }
  };

  const handleCopyMcpUrl = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setCopiedUrl(false);
    }
  };

  const toggleTimeline = (id: string) => {
    setExpandedTimelineIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredEvents = useMemo(
    () =>
      data.allEvents.filter((ev) => {
        if (clientFilter !== "all" && ev.client !== clientFilter) return false;
        if (toolFilter !== "all" && ev.tool !== toolFilter) return false;
        return true;
      }),
    [data.allEvents, clientFilter, toolFilter],
  );

  const maxRuleCount = data.offBrandStats.rules[0]?.count ?? 1;
  const { summary } = data;
  const hasEvents = summary.totalEvents > 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-7">
      {/* Page Title + MCP Endpoint Bar */}
      <section className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-neutral-950">Clients</h1>
              <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-600">
                MCP
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-500">
              Connect Client agents to <span className="font-medium text-neutral-800">{brandName}</span>, inspect the Retrieval log, and track what goes off-brand.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                autoRefresh
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:text-neutral-950"
              }`}
              title="Toggle 10-second live polling"
            >
              {autoRefresh ? "Live · 10s" : "Live off"}
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-neutral-800 transition hover:border-neutral-400 disabled:opacity-50"
            >
              <svg
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65M13.5 2.5v2.75h-2.75"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => setConsentOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-neutral-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800"
            >
              <span>Add to Claude</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>

        {/* Always-visible MCP Endpoint bar */}
        <div className="mt-4 flex flex-col gap-2 rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              MCP endpoint
            </span>
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-neutral-900">
              {mcpUrl}
            </code>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-[11px] text-neutral-400 md:inline">
              Synced {fmt.clock(lastUpdated)}
            </span>
            <button
              type="button"
              onClick={handleCopyMcpUrl}
              className="rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs font-medium text-neutral-800 transition hover:border-neutral-400 hover:bg-white"
            >
              {copiedUrl ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </section>

      {/* Overview KPI Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Client agents</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-950">
              {summary.connectedClientsCount}
            </span>
            <span className="text-xs text-neutral-500">{summary.activeClients7d} active this week</span>
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Reads (7d)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-950">{summary.reads7d}</span>
            {summary.readsTotal > summary.reads7d && (
              <span className="text-xs text-neutral-400">{summary.readsTotal} all-time</span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Avg brand-police</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            {summary.avgScore7d !== null ? (
              <>
                <span className="text-2xl font-semibold tracking-tight text-neutral-950">{summary.avgScore7d}</span>
                <span className="text-xs text-neutral-500">
                  / 100 · {summary.checks7d} {summary.checks7d === 1 ? "check" : "checks"}
                </span>
              </>
            ) : summary.avgScore !== null ? (
              <>
                <span className="text-2xl font-semibold tracking-tight text-neutral-950">{summary.avgScore}</span>
                <span className="text-xs text-neutral-500">
                  / 100 · {summary.checksTotal} {summary.checksTotal === 1 ? "check" : "checks"} all-time
                </span>
              </>
            ) : (
              <span className="text-2xl font-semibold tracking-tight text-neutral-300">—</span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">Off-brand caught (7d)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-950">{summary.offBrandCaught7d}</span>
            <span className="text-xs text-neutral-500">
              {data.offBrandStats.rules.length} {data.offBrandStats.rules.length === 1 ? "Rule" : "Rules"}
            </span>
          </div>
        </div>
      </section>

      {/* Connected Client Agents Table */}
      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-neutral-950">Connected Client agents</h2>
            <p className="text-xs text-neutral-500">
              Aggregated from live ClickHouse events · last 7 days with all-time fallback
            </p>
          </div>
          {hasEvents && (
            <span className="font-mono text-[11px] text-neutral-400">
              {data.eventsTruncated
                ? `latest ${summary.totalEvents} events · older ones not counted`
                : `${summary.totalEvents} total ${summary.totalEvents === 1 ? "event" : "events"}`}
            </span>
          )}
        </div>

        {data.connectedClients.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <div className="mx-auto max-w-md">
              <p className="text-sm font-medium text-neutral-900">No Client agent has read {brandName} yet</p>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-500">
                Connect Claude Desktop or Claude Code via <span className="font-medium text-neutral-800">Add to Claude</span>, or verify your MCP endpoint locally with{" "}
                <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">
                  npm run mcp:smoke -- {mcpUrl}
                </code>
                .
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setConsentOpen(true)}
                  className="rounded-lg bg-neutral-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800"
                >
                  Add to Claude
                </button>
                <button
                  type="button"
                  onClick={() => void handleSeedDemo()}
                  disabled={seeding}
                  className="rounded-lg border border-neutral-200 bg-white px-3.5 py-2 text-xs font-medium text-neutral-700 transition hover:border-neutral-400 hover:text-neutral-950 disabled:opacity-50"
                >
                  {seeding ? "Logging sample session…" : "Load sample session"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/70 text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                  <th className="px-5 py-2.5">Client agent</th>
                  <th className="px-4 py-2.5">Scopes</th>
                  <th className="px-4 py-2.5 text-right">Reads (7d)</th>
                  <th className="px-4 py-2.5 text-right">Checks &amp; avg score</th>
                  <th className="px-5 py-2.5 text-right">Last active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {data.connectedClients.map((agent) => {
                  const displayScore = agent.avgScore7d ?? agent.avgScore;
                  return (
                    <tr key={agent.client} className="transition hover:bg-neutral-50/70">
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-neutral-950">{agent.displayName}</div>
                        <div className="font-mono text-[11px] text-neutral-400">{agent.client}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-700">
                            {agent.scopes.join(" · ")}
                          </span>
                          <span className="inline-flex items-center rounded-md border border-dashed border-neutral-200 bg-white px-2 py-0.5 font-mono text-[11px] text-neutral-400">
                            no direct edit
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-neutral-900">
                        <span className="font-semibold">{agent.reads7d}</span>
                        {agent.readsTotal > agent.reads7d && (
                          <span className="ml-1.5 text-neutral-400">({agent.readsTotal} total)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <span className="font-mono text-xs text-neutral-500">
                            {agent.checks7d > 0
                              ? `${agent.checks7d} ${agent.checks7d === 1 ? "check" : "checks"}`
                              : agent.checksTotal > 0
                                ? `${agent.checksTotal} total`
                                : "0 checks"}
                          </span>
                          {displayScore !== null ? (
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-xs font-semibold ${scoreBadgeClass(displayScore)}`}
                            >
                              {displayScore}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-neutral-300">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right text-xs text-neutral-500" title={fmt.dateTime(agent.lastActive)}>
                        {fmt.relative(agent.lastActive)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Main Split: Retrieval Log (left) + Off-brand Caught This Week (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Retrieval Log */}
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-neutral-950">Retrieval log</h2>
              <p className="text-xs text-neutral-500">What each Client agent read and how its outputs scored</p>
            </div>
            <div className="inline-flex rounded-lg border border-neutral-200 bg-neutral-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLogView("timelines")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  logView === "timelines" ? "bg-white text-neutral-950 shadow-xs" : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                Output timelines ({data.timelines.length})
              </button>
              <button
                type="button"
                onClick={() => setLogView("events")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  logView === "events" ? "bg-white text-neutral-950 shadow-xs" : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                All events ({data.allEvents.length})
              </button>
            </div>
          </div>

          {logView === "timelines" ? (
            data.timelines.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-neutral-500">
                No output timelines recorded yet. Once a Client agent reads {brandName} and runs{" "}
                <code className="font-mono text-neutral-700">brand_police</code>, each output trace appears here.
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {data.timelines.map((timeline) => (
                  <TimelineCard
                    key={timeline.id}
                    timeline={timeline}
                    expanded={expandedTimelineIds.has(timeline.id)}
                    onToggle={() => toggleTimeline(timeline.id)}
                    fmt={fmt}
                  />
                ))}
              </div>
            )
          ) : (
            <div>
              {/* Filter bar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 bg-neutral-50/70 px-5 py-2.5">
                <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <span>Client</span>
                  <select
                    value={clientFilter}
                    onChange={(e) => setClientFilter(e.target.value)}
                    className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-xs text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  >
                    <option value="all">All ({data.availableClients.length})</option>
                    {data.availableClients.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <span>Tool</span>
                  <select
                    value={toolFilter}
                    onChange={(e) => setToolFilter(e.target.value)}
                    className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-xs text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  >
                    <option value="all">All ({data.availableTools.length})</option>
                    {data.availableTools.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                {(clientFilter !== "all" || toolFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setClientFilter("all");
                      setToolFilter("all");
                    }}
                    className="text-xs font-medium text-neutral-500 hover:text-neutral-900"
                  >
                    Reset
                  </button>
                )}

                <span className="ml-auto font-mono text-[11px] text-neutral-400">
                  {filteredEvents.length} {filteredEvents.length === 1 ? "row" : "rows"}
                </span>
              </div>

              {filteredEvents.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-neutral-500">
                  No Retrieval log events match the active filters.
                </div>
              ) : (
                <div className="max-h-[540px] overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 border-b border-neutral-100 bg-white text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                      <tr>
                        <th className="px-4 py-2">Time</th>
                        <th className="px-3 py-2">Client</th>
                        <th className="px-3 py-2">Tool</th>
                        <th className="px-3 py-2">Summary</th>
                        <th className="px-4 py-2 text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {filteredEvents.map((ev, idx) => (
                        <tr key={`${ev.ts}-${ev.client}-${ev.tool}-${idx}`} className="align-top hover:bg-neutral-50/70">
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-neutral-400" title={ev.ts}>
                            {fmt.dateTime(ev.ts)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-neutral-700">{ev.client}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-900">
                              {ev.tool}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="text-neutral-800">{ev.resultSummary || "—"}</div>
                            {Object.keys(ev.args ?? {}).length > 0 && (
                              <div className="mt-0.5 font-mono text-[11px] text-neutral-400">
                                {formatArgsCompact(ev.args)}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {typeof ev.score === "number" ? (
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${scoreBadgeClass(ev.score, ev.verdict)}`}
                              >
                                {ev.score}
                              </span>
                            ) : (
                              <span className="text-neutral-300">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Off-brand caught this week */}
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white lg:col-span-5">
          <div className="flex items-start justify-between gap-2 border-b border-neutral-100 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-neutral-950">Off-brand caught this week</h2>
              <p className="text-xs text-neutral-500">
                Recurring issues flagged by <code className="font-mono text-neutral-700">brand_police</code>, grouped by Rule
              </p>
            </div>
            {data.offBrandStats.totalChecks > 0 && (
              <span className="shrink-0 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-600">
                {data.offBrandStats.passRate ?? 0}% pass
              </span>
            )}
          </div>

          <div className="p-5">
            {data.offBrandStats.rules.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50/60 px-4 py-8 text-center">
                <p className="text-xs font-medium text-neutral-700">No off-brand issues caught in the last 7 days</p>
                <p className="mt-1 text-xs text-neutral-500">
                  {data.offBrandStats.totalChecks > 0
                    ? `All ${data.offBrandStats.totalChecks} brand-police checks passed cleanly.`
                    : "When brand-police flags Rule violations, the top recurring issues rank here."}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Compact weekly verdict summary */}
                <div className="grid grid-cols-4 gap-2 rounded-lg bg-neutral-50 p-2.5 text-center">
                  <div>
                    <div className="font-mono text-sm font-semibold text-neutral-950">
                      {data.offBrandStats.totalIssues}
                    </div>
                    <div className="text-[11px] text-neutral-500">Issues caught</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-semibold text-rose-700">
                      {data.offBrandStats.failedChecks}
                    </div>
                    <div className="text-[11px] text-neutral-500">Fail Verdicts</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-semibold text-amber-700">
                      {data.offBrandStats.needsHumanChecks}
                    </div>
                    <div className="text-[11px] text-neutral-500">Needs human</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-semibold text-emerald-700">
                      {data.offBrandStats.passedChecks}
                    </div>
                    <div className="text-[11px] text-neutral-500">Pass Verdicts</div>
                  </div>
                </div>

                {/* Horizontal Bar Chart */}
                <ul className="space-y-3.5" aria-label="Top off-brand Rules this week">
                  {data.offBrandStats.rules.map((item) => {
                    const widthPct = Math.max(8, Math.round((item.count / maxRuleCount) * 100));
                    return (
                      <li key={item.rule} className="space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {item.severity === "hard" && (
                                <span
                                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600"
                                  title="Hard Rule"
                                />
                              )}
                              <span className="text-xs font-medium leading-snug text-neutral-900">
                                {item.rule}
                              </span>
                            </div>
                            {(item.path || item.source) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {item.path && (
                                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600">
                                    {item.path}
                                  </span>
                                )}
                                {item.source && (
                                  <span className="rounded border border-neutral-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-neutral-500">
                                    src:{item.source}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="shrink-0 text-right font-mono text-xs">
                            <span className="font-semibold text-neutral-950">{item.count}</span>
                            <span className="ml-1 text-[11px] text-neutral-400">({item.share}%)</span>
                          </div>
                        </div>

                        <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                          <div
                            className={`h-full rounded-full transition-all ${
                              item.severity === "hard" ? "bg-neutral-950" : "bg-neutral-500"
                            }`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Consent Screen Modal */}
      <ClaudeConsentModal
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        brand={brand}
        brandName={brandName}
        mcpUrl={mcpUrl}
        mcpTools={mcpTools}
      />
    </div>
  );
}

function TimelineCard({
  timeline,
  expanded,
  onToggle,
  fmt,
}: {
  timeline: RetrievalTimeline;
  expanded: boolean;
  onToggle: () => void;
  fmt: TimeFormat;
}) {
  const showScoreDelta =
    timeline.initialScore !== null &&
    timeline.finalScore !== null &&
    timeline.initialScore !== timeline.finalScore;

  return (
    <div className="transition hover:bg-neutral-50/40">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full px-5 py-4 text-left"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-neutral-950">{timeline.title}</span>
              {timeline.channel && (
                <span className="rounded-md border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[10px] uppercase text-neutral-600">
                  {timeline.channel}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
              <span>{timeline.clientDisplayName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {timeline.steps.length} {timeline.steps.length === 1 ? "step" : "steps"}
              </span>
              <span aria-hidden="true">·</span>
              <span title={fmt.dateTime(timeline.endedAt)}>{fmt.relative(timeline.endedAt)}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {timeline.finalScore !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${scoreBadgeClass(
                  timeline.finalScore,
                  timeline.finalVerdict,
                )}`}
              >
                {showScoreDelta && <span className="opacity-65">{timeline.initialScore} →</span>}
                <span>{timeline.finalScore}</span>
                <span>{timeline.finalVerdict === "pass" ? "✓" : timeline.finalVerdict === "fail" ? "✗" : "!"}</span>
              </span>
            )}
            <svg
              className={`h-4 w-4 text-neutral-400 transition-transform ${expanded ? "rotate-180" : ""}`}
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path d="M4.5 6.5L8 10l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        {/* Narrative flow chips: get_brand -> get_skill(tiktok) -> ... */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {timeline.steps.map((step, idx) => (
            <span key={`${step.ts}-${idx}`} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${chipToneClass(step.chipTone)}`}
              >
                {step.chipLabel}
              </span>
              {idx < timeline.steps.length - 1 && (
                <span className="text-[11px] text-neutral-300" aria-hidden="true">
                  →
                </span>
              )}
            </span>
          ))}
        </div>
      </button>

      {/* Expandable chronological step trace */}
      {expanded && (
        <div className="border-t border-neutral-100 bg-neutral-50/70 px-5 py-4">
          <ol className="relative space-y-3 border-l border-neutral-200 pl-4">
            {timeline.steps.map((step, idx) => (
              <li key={`${step.ts}-${step.tool}-${idx}`} className="relative text-xs">
                <span
                  className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full border border-white ${
                    step.chipTone === "pass"
                      ? "bg-emerald-600"
                      : step.chipTone === "fail"
                        ? "bg-rose-600"
                        : step.chipTone === "warn"
                          ? "bg-amber-500"
                          : "bg-neutral-900"
                  }`}
                />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-neutral-950">{step.tool}</span>
                    <span className="font-mono text-[11px] text-neutral-400">{step.client}</span>
                    {step.score !== null && (
                      <span
                        className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${scoreBadgeClass(step.score, step.verdict)}`}
                      >
                        {step.score} {step.verdict ?? ""}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-neutral-400">{fmt.clock(step.ts)}</span>
                </div>

                {step.resultSummary && <p className="mt-1 text-neutral-700">{step.resultSummary}</p>}

                {Object.keys(step.args).length > 0 && (
                  <pre className="mt-1.5 overflow-x-auto rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-neutral-600">
                    {JSON.stringify(step.args, null, 2)}
                  </pre>
                )}

                {step.issues.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {step.issues.map((issue, issueIdx) => (
                      <li
                        key={`${issue.rule}-${issueIdx}`}
                        className="flex flex-wrap items-center gap-1.5 rounded-md border border-rose-100 bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-900"
                      >
                        <span className="font-semibold">{issue.rule}</span>
                        {issue.path && <code className="font-mono text-[10px] text-rose-700">[{issue.path}]</code>}
                        {issue.source && <code className="font-mono text-[10px] text-rose-700">src:{issue.source}</code>}
                        {issue.fix && <span className="text-rose-700">— {issue.fix}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
