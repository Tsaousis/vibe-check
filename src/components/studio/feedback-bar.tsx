"use client";

import Link from "next/link";
import { useState } from "react";
import type { Proposal } from "@/domain";
import type { StudioPiece, StudioVersion } from "@/lib/studio";

interface FeedbackBarProps {
  brand: string;
  piece: StudioPiece;
  targetVersion: StudioVersion;
  onProposalApplied?: () => void;
}

interface AppliedState {
  status: "accepted" | "rejected";
  written?: { path: string; version: number }[];
  regeneratedSkills?: string[];
}

export function FeedbackBar({ brand, piece, targetVersion, onProposalApplied }: FeedbackBarProps) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState<"keep" | "never" | null>(null);
  const [deciding, setDeciding] = useState<"accept" | "reject" | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applied, setApplied] = useState<AppliedState | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildSummarySnapshot(): string {
    if (targetVersion.frames && targetVersion.frames.length > 0) {
      return targetVersion.frames
        .map((f) => `${f.index}. ${f.scene}${f.caption ? ` — "${f.caption}"` : ""}`)
        .join("\n");
    }
    if (targetVersion.copy) return targetVersion.copy;
    return targetVersion.summary;
  }

  async function handleAction(action: "keep" | "never") {
    setError(null);
    setApplied(null);
    setSubmitting(action);
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/studio/feedback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          pieceId: piece.id,
          pieceTitle: piece.title,
          channel: piece.channel,
          format: targetVersion.format,
          versionLabel: targetVersion.label,
          note: note.trim() || undefined,
          summaryContext: buildSummarySnapshot(),
          frames: targetVersion.frames?.map((f) => ({
            index: f.index,
            timestamp: f.timecode,
            caption: f.caption || undefined,
            visual: f.scene,
          })),
          postCopy: targetVersion.copy,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create Proposal");
      setProposal(data.proposal as Proposal);
      setNote("");
      setShowPreview(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit Studio feedback");
    } finally {
      setSubmitting(null);
    }
  }

  async function handleDecision(decision: "accept" | "reject") {
    if (!proposal) return;
    setError(null);
    setDeciding(decision);
    try {
      const res = await fetch(
        `/api/brands/${encodeURIComponent(brand)}/proposals/${encodeURIComponent(proposal.id)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: decision, decidedBy: "Head of Brand" }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to record Change review");
      setApplied({
        status: decision === "accept" ? "accepted" : "rejected",
        written: data.written,
        regeneratedSkills: data.regeneratedSkills,
      });
      setProposal(data.proposal as Proposal);
      onProposalApplied?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply Change review");
    } finally {
      setDeciding(null);
    }
  }

  return (
    <section
      aria-label="Your call"
      className="rounded-xl border border-neutral-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Your call · {targetVersion.label}
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            Teach the Brand home with one click. Every reaction creates a sourced Proposal.
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center lg:max-w-2xl">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder='Optional note (e.g. "Love the golden hour opening" or "Too bright, keep it calm")'
            className="h-9 flex-1 rounded-full border border-neutral-200 bg-neutral-50 px-3.5 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-950 focus:bg-white focus:outline-none"
          />

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => handleAction("keep")}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-neutral-950 px-4 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
            >
              <span>✓</span>
              <span>{submitting === "keep" ? "Creating…" : "Keep this"}</span>
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => handleAction("never")}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 text-xs font-medium text-neutral-900 transition hover:border-red-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
            >
              <span>✕</span>
              <span>{submitting === "never" ? "Creating…" : "Never this"}</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Inline Change review card for the newly created Proposal */}
      {proposal && (
        <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-neutral-950 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                  Proposal
                </span>
                <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 font-mono text-[11px] text-neutral-600">
                  src: {proposal.source.kind}:{proposal.source.detail}
                </span>
                {applied && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      applied.status === "accepted"
                        ? "bg-neutral-950 text-white"
                        : "bg-neutral-200 text-neutral-600"
                    }`}
                  >
                    {applied.status === "accepted" ? "Live · Written to Brand home" : "Dismissed"}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm font-medium text-neutral-950">{proposal.summary}</p>
            </div>

            <Link
              href={`/brands/${encodeURIComponent(brand)}/reviews`}
              className="shrink-0 text-xs font-medium text-neutral-600 underline-offset-2 hover:text-neutral-950 hover:underline"
            >
              Change reviews →
            </Link>
          </div>

          {/* Affected Files & Skills */}
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-neutral-600">
            <div>
              <span className="font-medium text-neutral-900">Affected Files: </span>
              {proposal.changes.map((c, idx) => (
                <span key={c.path}>
                  {idx > 0 && ", "}
                  <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">
                    {c.path}
                  </code>
                </span>
              ))}
            </div>
            {proposal.affectedSkills.length > 0 && (
              <div>
                <span className="font-medium text-neutral-900">Skills to regenerate: </span>
                {proposal.affectedSkills.map((s, idx) => (
                  <span key={s}>
                    {idx > 0 && ", "}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">
                      {s}
                    </code>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Optional File preview toggle */}
          {proposal.changes.length > 0 && (
            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="cursor-pointer text-[11px] font-medium text-neutral-500 hover:text-neutral-900"
              >
                {showPreview
                  ? "Hide File preview ▲"
                  : proposal.changes.length > 1
                    ? `Preview ${proposal.changes.length} File changes ▼`
                    : "Preview File change ▼"}
              </button>
              {showPreview &&
                proposal.changes.map((change) => (
                  <div key={change.path} className="mt-2">
                    {proposal.changes.length > 1 && (
                      <div className="mb-1 font-mono text-[11px] text-neutral-500">{change.path}</div>
                    )}
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-neutral-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-neutral-800">
                      {change.content}
                    </pre>
                  </div>
                ))}
            </div>
          )}

          {/* Inline Yes / No Change review buttons OR live written links */}
          {!applied ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-3">
              <button
                type="button"
                disabled={deciding !== null}
                onClick={() => handleDecision("accept")}
                className="cursor-pointer rounded-full bg-neutral-950 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
              >
                {deciding === "accept" ? "Applying…" : "Yes (Apply now)"}
              </button>
              <button
                type="button"
                disabled={deciding !== null}
                onClick={() => handleDecision("reject")}
                className="cursor-pointer rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-medium text-neutral-700 hover:border-neutral-900 hover:text-neutral-950 disabled:opacity-50"
              >
                {deciding === "reject" ? "Dismissing…" : "No"}
              </button>
              <span className="ml-1 text-[11px] text-neutral-500">
                Yes writes the new Version to ClickHouse and regenerates affected Skills immediately.
              </span>
            </div>
          ) : applied.status === "accepted" && applied.written && applied.written.length > 0 ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-3 text-xs">
              <span className="font-medium text-neutral-900">Written to Brand home:</span>
              {applied.written.map((w) => (
                <Link
                  key={`${w.path}-${w.version}`}
                  href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(w.path)}&version=${w.version}`}
                  className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 py-0.5 font-mono text-[11px] text-neutral-900 hover:border-neutral-950"
                >
                  {w.path} <span className="text-neutral-400">v{w.version}</span> →
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
