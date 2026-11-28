"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Verdict } from "@/domain";
import type { BrandPaletteSwatch, RedPenAnnotation, StudioPiece } from "@/lib/studio";
import { FeedbackBar } from "./feedback-bar";
import { MediaPreview } from "./media-preview";
import { StudioHeader } from "./studio-header";
import { WhyChips } from "./why-chips";

interface StudioWorkspaceProps {
  brand: string;
  brandDisplayName: string;
  brands: string[];
  pieces: StudioPiece[];
  hasPersistedEvents: boolean;
  pendingProposals: number;
  logoUrl?: string;
  brandColors: BrandPaletteSwatch[];
}

function verdictPillStyle(verdict: Verdict): string {
  if (verdict === "pass") return "border-neutral-900 bg-neutral-950 text-white";
  if (verdict === "needs_human") return "border-neutral-300 bg-neutral-100 text-neutral-800";
  return "border-red-300 bg-red-50 text-red-700";
}

function verdictLabel(verdict: Verdict): string {
  if (verdict === "needs_human") return "needs human";
  return verdict;
}

function channelLabel(channel: string): string {
  const map: Record<string, string> = {
    tiktok: "TikTok",
    linkedin: "LinkedIn",
    instagram: "Instagram",
    video: "Video",
    image: "Image",
    text: "Text",
  };
  return map[channel] ?? channel;
}

export function StudioWorkspace({
  brand,
  brandDisplayName,
  brands,
  pieces,
  hasPersistedEvents,
  pendingProposals,
  logoUrl,
  brandColors,
}: StudioWorkspaceProps) {
  const router = useRouter();
  const [selectedPieceId, setSelectedPieceId] = useState<string>(pieces[0]?.id ?? "");
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) ?? pieces[0],
    [pieces, selectedPieceId],
  );

  // Default to the first offending frame on v1 (e.g., Frame 2 on Arbio TikTok) so red-pen annotations stand out immediately on load!
  const defaultV1Frame = useMemo(() => {
    const v1 = selectedPiece?.versions[0];
    const firstIssueFrame = v1?.annotations.find((a) => a.frameIndex)?.frameIndex;
    return firstIssueFrame ?? v1?.frames?.[0]?.index ?? 1;
  }, [selectedPiece]);

  const [v1Frame, setV1Frame] = useState<number>(defaultV1Frame);
  const [v2Frame, setV2Frame] = useState<number>(defaultV1Frame);
  const [syncFrames, setSyncFrames] = useState<boolean>(true);
  const [highlightedAnnId, setHighlightedAnnId] = useState<string | null>(null);

  function handleSelectPiece(piece: StudioPiece) {
    setSelectedPieceId(piece.id);
    const firstIssueFrame = piece.versions[0]?.annotations.find((a) => a.frameIndex)?.frameIndex ?? 1;
    setV1Frame(firstIssueFrame);
    setV2Frame(firstIssueFrame);
    setHighlightedAnnId(null);
  }

  function handleV1Frame(idx: number) {
    setV1Frame(idx);
    if (syncFrames) setV2Frame(idx);
  }

  function handleV2Frame(idx: number) {
    setV2Frame(idx);
    if (syncFrames) setV1Frame(idx);
  }

  function focusAnnotation(ann: RedPenAnnotation) {
    setHighlightedAnnId(ann.id);
    if (ann.frameIndex) {
      setV1Frame(ann.frameIndex);
      if (syncFrames) setV2Frame(ann.frameIndex);
    }
  }

  function focusAnnotationById(annId: string) {
    const v1 = selectedPiece?.versions[0];
    const match = v1?.annotations.find((a) => a.id === annId);
    if (match) focusAnnotation(match);
  }

  async function handleSeedDemo() {
    setSeeding(true);
    setSeedError(null);
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/studio/seed-demo`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to seed demo loop");
      router.refresh();
    } catch (err) {
      setSeedError(err instanceof Error ? err.message : "Could not seed demo loop");
    } finally {
      setSeeding(false);
    }
  }

  const v1 = selectedPiece?.versions[0];
  const v2 = selectedPiece && selectedPiece.versions.length > 1
    ? selectedPiece.versions[selectedPiece.versions.length - 1]
    : undefined;
  const activeFeedbackVersion = v2 ?? v1;
  const scoreDelta = v1 && v2 ? v2.score - v1.score : 0;
  const v2HardIssues = v2 ? v2.issues.filter((i) => i.severity === "hard").length : 0;
  const v2SoftIssues = v2 ? v2.issues.length - v2HardIssues : 0;
  const v2Clean = v2 ? v2.verdict === "pass" && v2HardIssues === 0 : false;
  const fixedFrameIndexes = v1
    ? v1.annotations
        .filter((a) => a.resolvedInNext && a.frameIndex !== undefined)
        .map((a) => a.frameIndex as number)
    : [];

  return (
    <div className="min-h-screen bg-white text-neutral-950">
      <StudioHeader
        brand={brand}
        brandDisplayName={brandDisplayName}
        brands={brands}
        hasPersistedEvents={hasPersistedEvents}
        pendingProposals={pendingProposals}
      />

      <div className="mx-auto flex max-w-[1600px] flex-col md:flex-row">
        {/* Left Rail: Outputs grouped by piece */}
        <aside className="w-full shrink-0 border-b border-neutral-200 bg-neutral-50/60 p-4 md:min-h-[calc(100vh-3.5rem)] md:w-72 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Studio outputs
            </h2>
            <span className="font-mono text-[11px] text-neutral-400">
              {pieces.length} piece{pieces.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {pieces.map((piece) => {
              const selected = piece.id === selectedPiece?.id;
              const firstV = piece.versions[0];
              const lastV = piece.versions[piece.versions.length - 1];
              const versionSpan =
                piece.versions.length > 1
                  ? `${firstV.label} → ${lastV.label}`
                  : firstV.label;

              return (
                <button
                  key={piece.id}
                  type="button"
                  onClick={() => handleSelectPiece(piece)}
                  className={`w-full cursor-pointer rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-neutral-950 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
                      : "border-neutral-200/80 bg-white/60 hover:border-neutral-400 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-700">
                      {channelLabel(piece.channel)}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${verdictPillStyle(
                        piece.latestVerdict,
                      )}`}
                    >
                      {piece.latestScore} · {verdictLabel(piece.latestVerdict)}
                    </span>
                  </div>

                  <div className="mt-2 text-sm font-medium leading-snug text-neutral-950">
                    {piece.title}
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-neutral-500">
                    <span className="font-mono">{versionSpan}</span>
                    <span>{piece.client}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Demo loop persistence action */}
          <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-neutral-900">
                {hasPersistedEvents ? "Retrieval log active" : "Demo loop preview"}
              </span>
              <span
                className={`h-2 w-2 rounded-full ${
                  hasPersistedEvents ? "bg-neutral-950" : "bg-neutral-300"
                }`}
              />
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
              {hasPersistedEvents
                ? "Showing real brand-police events from ClickHouse."
                : "No brand-police runs logged yet. Persist this demo loop to ClickHouse with one click."}
            </p>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDemo}
              className="mt-2.5 w-full cursor-pointer rounded-full border border-neutral-900 bg-neutral-950 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
            >
              {seeding
                ? "Seeding ClickHouse…"
                : hasPersistedEvents
                  ? "Seed another demo run"
                  : "Seed demo loop"}
            </button>
            {seedError && <p className="mt-1.5 text-[11px] text-red-600">{seedError}</p>}
          </div>

          {/* Brand palette reference strip */}
          {brandColors.length > 0 && (
            <div className="mt-5 border-t border-neutral-200 pt-4">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium uppercase tracking-wider text-neutral-400">
                  Brand palette
                </span>
                <Link
                  href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent("identity/colors.md")}`}
                  className="text-neutral-500 hover:text-neutral-950"
                >
                  colors.md →
                </Link>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {brandColors.slice(0, 6).map((c) => (
                  <span
                    key={`${c.name}-${c.hex}`}
                    title={`${c.name} (${c.hex})`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[10px] text-neutral-700"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="font-mono">{c.hex}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Main Studio Canvas */}
        <main className="min-w-0 flex-1 px-5 py-5 lg:px-8">
          {selectedPiece && v1 ? (
            <div className="mx-auto max-w-[1160px] space-y-5">
              {/* Demo preview callout banner when no real events exist yet */}
              {selectedPiece.isDemoPreview && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-neutral-700">
                    <span className="rounded-full bg-neutral-950 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                      Demo loop
                    </span>
                    <span>
                      Previewing {brandDisplayName}&apos;s v1 → v2 loop. Click <strong>Seed demo loop</strong> to write these real{" "}
                      <code className="font-mono">brand_police</code> events into ClickHouse.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={handleSeedDemo}
                    className="shrink-0 cursor-pointer rounded-full border border-neutral-300 bg-white px-3 py-1 font-medium text-neutral-900 hover:border-neutral-950 disabled:opacity-50"
                  >
                    {seeding ? "Seeding…" : "Persist to ClickHouse"}
                  </button>
                </div>
              )}

              {/* Piece Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-200 pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-700">
                      {channelLabel(selectedPiece.channel)}
                    </span>
                    <span className="text-xs text-neutral-400">·</span>
                    <span className="font-mono text-xs text-neutral-500">
                      Client agent: {selectedPiece.client}
                    </span>
                    {v1 && v2 && (
                      <>
                        <span className="text-xs text-neutral-400">·</span>
                        <span className="font-mono text-xs text-neutral-700">
                          {v1.label} ({v1.score}) → {v2.label} ({v2.score}){" "}
                          {scoreDelta > 0 && (
                            <span className="font-semibold text-neutral-950">+{scoreDelta}</span>
                          )}
                        </span>
                      </>
                    )}
                  </div>
                  <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-neutral-950">
                    {selectedPiece.title}
                  </h1>
                  <p className="mt-1 text-sm text-neutral-500">{selectedPiece.brief}</p>
                </div>

                {selectedPiece.format === "video" && v2 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-700">
                    <input
                      type="checkbox"
                      checked={syncFrames}
                      onChange={(e) => {
                        setSyncFrames(e.target.checked);
                        if (e.target.checked) setV2Frame(v1Frame);
                      }}
                      className="accent-neutral-950"
                    />
                    Sync v1 &amp; v2 frames
                  </label>
                )}
              </div>

              {/* Side-by-side v1 vs v2 Comparison */}
              <div className={`grid gap-5 ${v2 ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"}`}>
                {/* v1 Card (Before — with red-pen annotations) */}
                <section
                  aria-label={`${v1.label} before brand-police fixes`}
                  className="flex flex-col rounded-2xl border border-neutral-200 bg-neutral-50/40 p-5"
                >
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-neutral-200 px-2 py-0.5 font-mono text-xs font-semibold text-neutral-900">
                        {v1.label}
                      </span>
                      <span className="text-xs text-neutral-500">
                        {v2 ? "Before brand-police fixes" : "Latest check"}
                      </span>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium ${verdictPillStyle(
                        v1.verdict,
                      )}`}
                    >
                      {v1.score} · {verdictLabel(v1.verdict)}
                    </span>
                  </div>

                  <MediaPreview
                    brand={brand}
                    brandDisplayName={brandDisplayName}
                    version={v1}
                    logoUrl={logoUrl}
                    activeFrameIndex={v1Frame}
                    onSelectFrame={handleV1Frame}
                    highlightedAnnotationId={highlightedAnnId}
                    onSelectAnnotation={focusAnnotation}
                  />

                  {/* Red-pen annotations ledger */}
                  {v1.annotations.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-neutral-200 pt-3.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-red-700">
                        <span>brand-police red-pen issues ({v1.annotations.length})</span>
                        <span className="font-normal normal-case text-neutral-400">
                          Click to jump to frame
                        </span>
                      </div>

                      {v1.annotations.map((ann) => {
                        const active = highlightedAnnId === ann.id;
                        return (
                          <div
                            key={ann.id}
                            onClick={() => focusAnnotation(ann)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                focusAnnotation(ann);
                              }
                            }}
                            className={`cursor-pointer rounded-xl border p-3 transition ${
                              active
                                ? "border-red-500 bg-red-50/90 ring-1 ring-red-400"
                                : "border-red-200/80 bg-white hover:border-red-400"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-red-700">
                                {ann.label}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                                  ann.severity === "hard"
                                    ? "bg-red-600 text-white"
                                    : "bg-red-100 text-red-800"
                                }`}
                              >
                                {ann.severity}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-neutral-700">
                              <span className="font-medium text-neutral-900">Fix: </span>
                              {ann.fix}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-neutral-500">
                              <Link
                                href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(ann.path)}`}
                                onClick={(e) => e.stopPropagation()}
                                className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-700 hover:bg-neutral-200"
                              >
                                {ann.path}
                              </Link>
                              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-600">
                                src: {ann.source}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* v2 Card (After — passing brand-police) */}
                {v2 && (
                  <section
                    aria-label={`${v2.label} after brand-police fixes`}
                    className="flex flex-col rounded-2xl border border-neutral-900/15 bg-white p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]"
                  >
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-neutral-950 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                          {v2.label}
                        </span>
                        <span className="text-xs text-neutral-500">
                          {v2Clean ? "After brand-police fixes" : "Latest check"}
                        </span>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium ${verdictPillStyle(
                          v2.verdict,
                        )}`}
                      >
                        {v2.score} · {verdictLabel(v2.verdict)}
                      </span>
                    </div>

                    <MediaPreview
                      brand={brand}
                      brandDisplayName={brandDisplayName}
                      version={v2}
                      logoUrl={logoUrl}
                      activeFrameIndex={v2Frame}
                      onSelectFrame={handleV2Frame}
                      highlightedAnnotationId={null}
                      isAfterVersion
                      fixedFrameIndexes={fixedFrameIndexes}
                    />

                    {/* Passing verification summary */}
                    <div className="mt-4 border-t border-neutral-200 pt-3.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                        <span>brand-police check</span>
                        <span className={`font-mono ${v2HardIssues > 0 ? "text-red-700" : "text-neutral-900"}`}>
                          {v2HardIssues} hard issue{v2HardIssues === 1 ? "" : "s"}
                          {v2SoftIssues > 0 && ` · ${v2SoftIssues} soft`}
                        </span>
                      </div>
                      <p className="mt-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs leading-relaxed text-neutral-700">
                        {v2.summary}
                      </p>
                    </div>
                  </section>
                )}
              </div>

              {/* What changed (v1 → v2 Diff callout) */}
              {selectedPiece.diffSummary.length > 0 && (
                <section
                  aria-label="What changed between v1 and v2"
                  className="rounded-xl border border-neutral-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      What changed ({v1.label} → {v2?.label})
                    </h3>
                    <span className="font-mono text-[11px] text-neutral-500">
                      {v1.verdict} ({v1.score}) → {v2?.verdict} ({v2?.score})
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                    {selectedPiece.diffSummary.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-neutral-950">
                            {item.target}
                          </span>
                          <span className="font-mono text-[10px] text-neutral-500">
                            {item.source}
                          </span>
                        </div>
                        <div className="mt-1.5 space-y-1">
                          <div className="flex gap-1.5 text-red-700">
                            <span className="shrink-0 font-mono">−</span>
                            <span className="line-through decoration-red-400/70">{item.before}</span>
                          </div>
                          <div className="flex gap-1.5 text-neutral-900">
                            <span className="shrink-0 font-mono font-bold">+</span>
                            <span>{item.after}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* "Why it looks like this" chips */}
              {activeFeedbackVersion && (
                <WhyChips
                  key={`${selectedPiece.id}-${activeFeedbackVersion.label}`}
                  chips={activeFeedbackVersion.whyChips}
                  onHighlightAnnotation={focusAnnotationById}
                />
              )}

              {/* Your call: Keep this / Never this → real Proposals + inline Change review */}
              {activeFeedbackVersion && (
                <FeedbackBar
                  key={`${selectedPiece.id}-${activeFeedbackVersion.label}`}
                  brand={brand}
                  piece={selectedPiece}
                  targetVersion={activeFeedbackVersion}
                  onProposalApplied={() => router.refresh()}
                />
              )}
            </div>
          ) : (
            <div className="py-20 text-center text-sm text-neutral-500">
              No outputs yet for this Brand.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
