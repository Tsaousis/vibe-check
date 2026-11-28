"use client";

import { useEffect, useRef, useState } from "react";

interface ClaudeConsentModalProps {
  open: boolean;
  onClose: () => void;
  brand: string;
  brandName: string;
  mcpUrl: string;
  /** Tools the MCP endpoint exposes; scopes for tools that are not available are not offered. */
  mcpTools: string[];
}

const ALLOWED_SCOPES: { title: string; detail: string; tools: string[] }[] = [
  {
    title: "Read brand (identity, voice, direction)",
    detail: "Fetch colour tokens, typography, tone, vocabulary and current focus via get_brand, get_direction and File tools.",
    tools: ["get_brand", "get_direction"],
  },
  {
    title: "Read references and exemplary work",
    detail: "Query weighted References and approved outputs via get_references, ls, cat, grep and search.",
    tools: ["get_references", "ls", "cat", "grep", "search"],
  },
  {
    title: "Use skills",
    detail: "Load Brand-specific Skills (TikTok, LinkedIn, Instagram) via get_skill.",
    tools: ["get_skill"],
  },
  {
    title: "Check outputs against brand rules (brand_police)",
    detail: "Submit drafts, scenes or media to brand_police for a Verdict and concrete fixes.",
    tools: ["brand_police"],
  },
  {
    title: "Propose rule changes (a human approves)",
    detail: "Submit Proposals via propose_change; nothing goes live until a human accepts the Change review.",
    tools: ["propose_change"],
  },
];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ClaudeConsentModal({ open, onClose, brand, brandName, mcpUrl, mcpTools }: ClaudeConsentModalProps) {
  const [step, setStep] = useState<"consent" | "connected">("consent");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [probeState, setProbeState] = useState<"idle" | "checking" | "live" | "error">("idle");
  const [probeMessage, setProbeMessage] = useState<string>("");

  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = () => {
    setStep("consent");
    setProbeState("idle");
    setProbeMessage("");
    onClose();
  };
  const handleCloseRef = useRef(handleClose);
  useEffect(() => {
    handleCloseRef.current = handleClose;
  });

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog)?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const allowedScopes = ALLOWED_SCOPES.filter((scope) => scope.tools.some((t) => mcpTools.includes(t)));
  const grantedSummary = [
    "read",
    mcpTools.includes("get_skill") && "skills",
    mcpTools.includes("brand_police") && "brand-police",
    mcpTools.includes("propose_change") && "propose",
  ]
    .filter(Boolean)
    .join(", ");

  const desktopUrl = `${mcpUrl}?client=claude-desktop`;
  const codeUrl = `${mcpUrl}?client=claude-code`;
  const claudeCodeCommand = `claude mcp add --transport http ${brand} "${codeUrl}"`;
  const isLocalhost = mcpUrl.includes("localhost") || mcpUrl.includes("127.0.0.1");

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const checkEndpoint = async () => {
    setProbeState("checking");
    setProbeMessage("");
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/clients/probe`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; tools?: string[]; error?: string } | null;
      if (!res.ok || !body?.ok) throw new Error(body?.error ? `MCP endpoint error: ${body.error}` : `HTTP ${res.status}`);
      setProbeState("live");
      setProbeMessage(`MCP endpoint live · ${body.tools?.length ?? 0} tools`);
    } catch (err) {
      setProbeState("error");
      setProbeMessage((err as Error).message || "Could not reach endpoint");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-neutral-200 bg-white shadow-2xl outline-none"
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-neutral-100 px-6 py-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <span className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-700">
                Claude
              </span>
              <span aria-hidden="true">↔</span>
              <span className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-700">
                {brand}
              </span>
            </div>
            <h2 id="consent-modal-title" className="mt-2.5 text-xl font-semibold tracking-tight text-neutral-950">
              {step === "consent"
                ? `Allow Claude to access the ${brandName} brand?`
                : `Connect Claude to ${brandName}`}
            </h2>
            <p className="mt-1 text-sm text-neutral-500">
              {step === "consent"
                ? "Review the exact scopes granted to this Client agent before issuing the MCP endpoint."
                : "Your MCP endpoint is ready. Paste it into Claude Desktop or add it via Claude Code."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-900"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {step === "consent" ? (
          <div className="px-6 py-5">
            {/* Allowed */}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Allowed</div>
              <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white">
                {allowedScopes.map((scope) => (
                  <li key={scope.title} className="flex items-start gap-3 px-4 py-3">
                    <span
                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white"
                      aria-hidden="true"
                    >
                      <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                        <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-neutral-950">{scope.title}</div>
                      <div className="mt-0.5 text-xs text-neutral-500">{scope.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Not allowed */}
            <div className="mt-5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Not allowed</div>
              <div className="mt-2 flex items-center gap-3 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-4 py-3">
                <span
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-neutral-300 bg-white text-neutral-400"
                  aria-hidden="true"
                >
                  <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                  </svg>
                </span>
                <div>
                  <div className="text-sm font-medium text-neutral-500 line-through">Edit brand directly</div>
                  <div className="text-xs text-neutral-500">
                    Client agents can never overwrite Brand home Files or auto-apply Rules without human approval.
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="mt-6 flex items-center justify-between gap-3 border-t border-neutral-100 pt-5">
              <p className="text-xs text-neutral-500">Every tool call is recorded in the Retrieval log.</p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-lg border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep("connected")}
                  className="rounded-lg bg-neutral-950 px-5 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
                >
                  Allow
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5 px-6 py-5">
            {/* Status bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-neutral-700">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    probeState === "live"
                      ? "bg-emerald-600"
                      : probeState === "error"
                        ? "bg-rose-600"
                        : "bg-neutral-900"
                  }`}
                />
                <span className="font-medium">
                  {probeMessage || `Access granted · ${grantedSummary} only`}
                </span>
              </div>
              <button
                type="button"
                onClick={checkEndpoint}
                disabled={probeState === "checking"}
                className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 transition hover:border-neutral-300 hover:text-neutral-950 disabled:opacity-50"
              >
                {probeState === "checking" ? "Checking…" : "Check endpoint"}
              </button>
            </div>

            {/* Claude Desktop setup card */}
            <div className="rounded-xl border border-neutral-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-950">Claude Desktop</h3>
                  <p className="text-xs text-neutral-500">Custom MCP connector (streamable HTTP, no OAuth)</p>
                </div>
                <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-600">
                  client=claude-desktop
                </span>
              </div>

              <div className="mt-3 flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-neutral-900">
                  {desktopUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("desktop-url", desktopUrl)}
                  className="shrink-0 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 transition hover:border-neutral-400"
                >
                  {copiedKey === "desktop-url" ? "Copied" : "Copy URL"}
                </button>
              </div>

              <ol className="mt-3 space-y-1.5 text-xs text-neutral-600">
                <li>
                  <span className="font-semibold text-neutral-900">1.</span> Open Claude Desktop →{" "}
                  <span className="font-medium text-neutral-900">Settings → Connectors → Add custom connector</span>.
                </li>
                <li>
                  <span className="font-semibold text-neutral-900">2.</span> Name it{" "}
                  <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[11px] text-neutral-800">
                    Vibe Check ({brand})
                  </code>{" "}
                  and paste the URL above.
                </li>
                <li>
                  <span className="font-semibold text-neutral-900">3.</span> Leave OAuth settings empty and click{" "}
                  <span className="font-medium text-neutral-900">Add</span>.
                </li>
              </ol>

              {isLocalhost && (
                <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-[11px] text-neutral-500">
                  Running on <code className="font-mono text-neutral-700">localhost</code>? Claude Desktop connects from Anthropic&apos;s cloud — run{" "}
                  <code className="font-mono text-neutral-800">npm run tunnel</code> and set{" "}
                  <code className="font-mono text-neutral-800">APP_BASE_URL</code> to your tunnel URL.
                </p>
              )}
            </div>

            {/* Claude Code setup card */}
            <div className="rounded-xl border border-neutral-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-950">Claude Code</h3>
                  <p className="text-xs text-neutral-500">Runs locally — connects straight to localhost or a tunnel</p>
                </div>
                <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-600">
                  client=claude-code
                </span>
              </div>

              <div className="mt-3 flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-neutral-900">
                  {codeUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("code-url", codeUrl)}
                  className="shrink-0 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 transition hover:border-neutral-400"
                >
                  {copiedKey === "code-url" ? "Copied" : "Copy URL"}
                </button>
              </div>

              <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-neutral-950 px-3 py-2.5 text-neutral-100">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs">
                  {claudeCodeCommand}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("code-cmd", claudeCodeCommand)}
                  className="shrink-0 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/20"
                >
                  {copiedKey === "code-cmd" ? "Copied" : "Copy cmd"}
                </button>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
              <button
                type="button"
                onClick={() => setStep("consent")}
                className="text-xs font-medium text-neutral-500 transition hover:text-neutral-900"
              >
                ← Review permissions
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg bg-neutral-950 px-5 py-2 text-sm font-medium text-white transition hover:bg-neutral-800"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
