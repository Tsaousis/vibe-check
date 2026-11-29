"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ApprovalState } from "@/brand-service/types";
import {
  approvalBlockers,
  describeApprovalResponse,
  type ApprovalOutcome,
  type OnboardingRunState,
} from "@/lib/onboarding-helpers";

interface ScreenMeetBrandProps {
  state: OnboardingRunState;
  onStartOver: () => void;
  onResolveConflicts: () => void;
}

/** Screen 1d: Meet your brand — celebratory summary with 4 glass cards + 3 next-step actions. */
export function ScreenMeetBrand({ state, onStartOver, onResolveConflicts }: ScreenMeetBrandProps) {
  const [showInvite, setShowInvite] = useState(false);
  const [serverApproval, setServerApproval] = useState<ApprovalState | null>(null);
  const [approving, setApproving] = useState(false);
  const [outcome, setOutcome] = useState<ApprovalOutcome | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/brands/${encodeURIComponent(state.brand)}/approval`)
      .then((res) => (res.ok ? (res.json() as Promise<ApprovalState>) : null))
      .then((data) => {
        if (!cancelled) setServerApproval(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state.brand]);

  const blockers = approvalBlockers(state, serverApproval);
  const alreadyApproved = serverApproval?.approved && !outcome;

  const approve = async () => {
    setApproving(true);
    let next: ApprovalOutcome;
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(state.brand)}/approval`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ approvedBy: "Head of Brand" }),
      });
      next = describeApprovalResponse(res.status, await res.json().catch(() => null));
    } catch (err) {
      next = { kind: "error", message: (err as Error).message || "Couldn't reach the server" };
    }
    setOutcome(next);
    setApproving(false);
  };
  const [copiedField, setCopiedField] = useState<"home" | "readme" | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const brandHomeUrl = `${origin}/brands/${state.brand}`;
  const readmeShareUrl = `${origin}/brands/${state.brand}?path=README.md`;

  const copyLink = (kind: "home" | "readme", value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedField(kind);
    setTimeout(() => setCopiedField((cur) => (cur === kind ? null : cur)), 1600);
  };

  const barSwatches = state.swatches.length
    ? state.swatches
    : [
        { hex: "#1F232B", name: "Ink" },
        { hex: "#0099FF", name: "Blue" },
        { hex: "#E5E5EA", name: "Mist" },
      ];

  const pillars = [
    { label: "DNA", count: state.summary.dna, detail: "Purpose, values and personality" },
    { label: "Strategy", count: state.summary.strategy, detail: "Audience, positioning and promise" },
    { label: "Identity", count: state.summary.identity, detail: "Visual, type, motion and sound" },
    { label: "Expression", count: state.summary.expression, detail: "Voice, messaging and behavior" },
    { label: "Activation", count: state.summary.activation, detail: "Campaigns, offers and examples" },
  ];

  return (
    <section className="animate-apple-screen mx-auto flex min-h-[calc(100vh-112px)] max-w-5xl flex-col items-center justify-center px-6 py-8">
      {/* Celebratory Hero Card with Brand colour bar */}
      <div className="apple-glass w-full overflow-hidden rounded-[32px]">
        {/* Brand colour bar preview */}
        <div className="flex h-2 w-full">
          {barSwatches.map((s) => (
            <div key={s.hex} className="h-full flex-1" style={{ backgroundColor: s.hex }} title={`${s.name} ${s.hex}`} />
          ))}
        </div>

        <div className="px-7 py-10 text-center sm:px-12 sm:py-12">
          {state.logos[0] && (
            <div className="mx-auto mb-5 flex h-14 w-fit items-center justify-center rounded-2xl border border-black/[0.06] bg-white px-5 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={state.logos[0].url}
                alt={`${state.brandName} logo`}
                className="max-h-9 max-w-[180px] object-contain"
              />
            </div>
          )}

          <div className="inline-flex items-center gap-2 rounded-full bg-[#34C759]/12 px-3.5 py-1 text-[12.5px] font-semibold text-[#248A3D]">
            <span>✓</span>
            <span>Brand home live · {state.summary.totalFiles} Files</span>
          </div>

          <h1 className="mt-5 text-5xl font-semibold tracking-[-0.04em] text-[#1F232B] sm:text-[60px] sm:leading-[1.04]">
            Meet {state.brandName}.
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-[#535862] sm:text-[20px]">
            {state.tagline || `${state.brandName}’s Brand home is structured, sourced and ready for every Client agent.`}
          </p>

          {/* Five-pillar Calibration summary */}
          <div className="mt-10 grid grid-cols-1 gap-3 text-left sm:grid-cols-2 lg:grid-cols-5">
            {pillars.map((pillar, index) => (
              <div
                key={pillar.label}
                style={{ animationDelay: `${index * 45}ms` }}
                className="animate-apple-pop rounded-[22px] border border-black/[0.06] bg-[#FAFAFA]/90 p-5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#535862]">{pillar.label}</span>
                  <span className="text-2xl font-semibold tabular-nums tracking-tight text-[#1F232B]">{pillar.count}</span>
                </div>
                <div className="mt-1 text-[12px] text-[#535862]">{pillar.count === 1 ? "File" : "Files"}</div>
                <p className="mt-3 text-[12px] leading-relaxed text-[#535862]">{pillar.detail}</p>
              </div>
            ))}
          </div>

          {/* Approval: blocked until every Conflict is settled, then Skills are generated */}
          <div className="mx-auto mt-8 max-w-2xl rounded-[22px] border border-black/[0.06] bg-white/90 p-5 text-left">
            {blockers.length > 0 ? (
              <div>
                <p className="text-[15px] font-semibold text-[#1F232B]">
                  Settle {blockers.length} open Conflict{blockers.length > 1 ? "s" : ""} before approving
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-[#535862]">
                  {blockers.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
                <button type="button" onClick={onResolveConflicts} className="apple-pill-secondary mt-4 px-5 py-2 text-[14px]">
                  Resolve Conflicts
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[#1F232B]">
                    {alreadyApproved ? "Brand approved" : "Approve this Brand"}
                  </p>
                  <p
                    role={outcome && outcome.kind !== "approved" ? "alert" : undefined}
                    className={`text-[13px] ${outcome && outcome.kind !== "approved" ? "text-[#D70015]" : "text-[#535862]"}`}
                  >
                    {outcome
                      ? outcome.message
                      : alreadyApproved
                        ? `Approved by ${serverApproval?.approval?.approved_by}. Approve again to regenerate Skills.`
                        : "Locks in the five pillars and generates the TikTok, LinkedIn and Instagram Skills."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={approve}
                  disabled={approving}
                  className="apple-pill-primary shrink-0 px-6 py-2.5 text-[15px] disabled:opacity-50"
                >
                  {approving ? "Approving…" : outcome?.kind === "approved" || alreadyApproved ? "Regenerate Skills" : outcome ? "Try again" : "Approve Brand"}
                </button>
              </div>
            )}
          </div>

          {/* Three crisp next-step actions */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              href={`/brands/${state.brand}/clients`}
              className="apple-pill-primary inline-flex items-center gap-2 px-7 py-3 text-[15.5px]"
            >
              <span>Connect Claude</span>
              <span aria-hidden="true">→</span>
            </Link>

            <Link
              href={`/brands/${state.brand}`}
              className="apple-pill-secondary inline-flex items-center gap-2 px-7 py-3 text-[15.5px]"
            >
              <span>Open brand home</span>
            </Link>

            <button
              type="button"
              onClick={() => setShowInvite((v) => !v)}
              className="rounded-full px-5 py-3 text-[15px] font-medium text-[#0099FF] transition-colors hover:bg-[#0099FF]/[0.07]"
            >
              Invite your team
            </button>
          </div>

          {/* Inline / Sheet Invite Panel */}
          {showInvite && (
            <div className="animate-apple-pop mx-auto mt-6 max-w-xl rounded-[22px] border border-black/[0.07] bg-white/95 p-5 text-left shadow-[0_12px_36px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#1F232B]">Share {state.brandName} with your team</h3>
                  <p className="mt-0.5 text-[13px] text-[#535862]">
                    Send the Brand home or the five-minute new-joiner README.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInvite(false)}
                  className="rounded-full p-1.5 text-[#535862] hover:bg-black/[0.05] hover:text-[#1F232B]"
                  aria-label="Close invite sheet"
                >
                  ✕
                </button>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#535862]">
                    Team invite link (Brand home)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={brandHomeUrl}
                      className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-[#FAFAFA] px-3 py-2 font-mono text-[12.5px] text-[#1F232B]"
                    />
                    <button
                      type="button"
                      onClick={() => copyLink("home", brandHomeUrl)}
                      className="apple-pill-primary shrink-0 px-4 py-2 text-[13px]"
                    >
                      {copiedField === "home" ? "Copied ✓" : "Copy"}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#535862]">
                    New-joiner README share link
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={readmeShareUrl}
                      className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-[#FAFAFA] px-3 py-2 font-mono text-[12.5px] text-[#1F232B]"
                    />
                    <button
                      type="button"
                      onClick={() => copyLink("readme", readmeShareUrl)}
                      className="apple-pill-secondary shrink-0 px-4 py-2 text-[13px]"
                    >
                      {copiedField === "readme" ? "Copied ✓" : "Copy"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onStartOver}
        className="mt-6 text-[13.5px] font-medium text-[#535862] transition-colors hover:text-[#1F232B]"
      >
        Onboard another brand
      </button>
    </section>
  );
}
