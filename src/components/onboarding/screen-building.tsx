"use client";

import { useEffect, useRef, useState } from "react";
import {
  ONBOARDING_STAGES,
  type ConflictItem,
  type OnboardingRunState,
  type OnboardingStage,
} from "@/lib/onboarding-helpers";

interface ScreenBuildingProps {
  state: OnboardingRunState;
  onAnswerConflict: (item: ConflictItem, answer: { optionId?: string; text?: string; answerLabel: string }) => Promise<void>;
  onContinueToMeetBrand: () => void;
  onRetry: () => void;
  onBack: () => void;
}

const SOURCE_PILL_COLORS: Record<string, string> = {
  web: "bg-sky-50 text-sky-700 border-sky-200/70",
  css: "bg-indigo-50 text-indigo-700 border-indigo-200/70",
  brandbook: "bg-violet-50 text-violet-700 border-violet-200/70",
  figma: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200/70",
  canva: "bg-cyan-50 text-cyan-700 border-cyan-200/70",
  notion: "bg-stone-100 text-stone-700 border-stone-200/80",
  slack: "bg-amber-50 text-amber-800 border-amber-200/70",
  instagram: "bg-rose-50 text-rose-700 border-rose-200/70",
  tiktok: "bg-neutral-100 text-neutral-700 border-neutral-200/80",
  linkedin: "bg-blue-50 text-blue-700 border-blue-200/70",
  identity: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
  voice: "bg-teal-50 text-teal-700 border-teal-200/70",
  references: "bg-orange-50 text-orange-700 border-orange-200/70",
  skills: "bg-blue-50 text-[#0071E3] border-blue-200/70",
  conflict: "bg-amber-50 text-amber-800 border-amber-200/70",
  asset: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
  warning: "bg-red-50 text-red-700 border-red-200/70",
};

function stageProgressPercent(active: OnboardingStage, completed: OnboardingStage[], isDone: boolean): number {
  if (isDone) return 100;
  const idx = ONBOARDING_STAGES.findIndex((s) => s.id === active);
  const base = Math.max(completed.length, idx) * 25;
  return Math.min(92, Math.max(14, base + 14));
}

function ConflictCard({
  item,
  index,
  onAnswer,
}: {
  item: ConflictItem;
  index: number;
  onAnswer: (answer: { optionId?: string; text?: string; answerLabel: string }) => Promise<void>;
}) {
  const [customText, setCustomText] = useState("");
  const [showCustom, setShowCustom] = useState(false);

  if (item.status === "resolved") {
    return (
      <div className="animate-apple-pop rounded-[20px] border border-[#34C759]/30 bg-[#34C759]/[0.06] p-4">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#34C759] text-white">
            <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M3.5 8.5 6.5 11.5 12.5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#248A3D]">
              Settled · Head of Brand
            </div>
            <p className="mt-1 text-[13.5px] font-medium leading-snug text-[#1D1D1F]">{item.answerLabel}</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {item.question.affectedPaths.map((p) => (
                <span key={p} className="rounded-md bg-white/80 px-1.5 py-0.5 font-mono text-[10.5px] text-[#6E6E73]">
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const busy = item.status === "submitting";

  return (
    <div className="animate-apple-pop rounded-[20px] border border-black/[0.08] bg-white/95 p-4 shadow-[0_6px_20px_rgba(0,0,0,0.04)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0071E3]">
          Question {index + 1}
        </span>
        <div className="flex flex-wrap gap-1">
          {item.question.affectedPaths.map((p) => (
            <span key={p} className="rounded-md bg-black/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] text-[#6E6E73]">
              {p}
            </span>
          ))}
        </div>
      </div>

      <p className="mt-2 text-[13.5px] font-medium leading-snug text-[#1D1D1F]">{item.question.question}</p>
      {item.error && (
        <p role="alert" className="mt-1.5 text-[12px] font-medium text-[#D70015]">
          {item.error}
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2">
        {item.question.options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            disabled={busy}
            onClick={() => onAnswer({ optionId: opt.id, answerLabel: opt.label })}
            className="group flex flex-col items-start rounded-2xl border border-black/[0.08] bg-[#FBFBFD] px-3.5 py-2.5 text-left transition-all hover:border-[#0071E3] hover:bg-[#0071E3]/[0.04] active:scale-[0.99] disabled:opacity-50"
          >
            <span className="text-[13px] font-medium text-[#1D1D1F] group-hover:text-[#0071E3]">{opt.label}</span>
            <span className="mt-0.5 font-mono text-[10.5px] text-[#86868B]">
              [src: {opt.source.kind}:{opt.source.detail.replace(/^https?:\/\//, "").slice(0, 34)}]
            </span>
          </button>
        ))}
      </div>

      <div className="mt-2.5">
        {!showCustom ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowCustom(true)}
            className="text-[12px] font-medium text-[#6E6E73] hover:text-[#0071E3]"
          >
            + Write your own rule
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customText.trim()) return;
              void onAnswer({ text: customText.trim(), answerLabel: customText.trim() });
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="e.g. Never use exclamation marks."
              className="min-w-0 flex-1 rounded-xl border border-black/[0.1] bg-white px-2.5 py-1.5 text-[12.5px] focus:border-[#0071E3] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !customText.trim()}
              className="apple-pill-primary px-3 py-1.5 text-[12px]"
            >
              Save
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/** Screen 1c: Getting to know you — 4-stage progress bar + 3-column Apple glass live studio. */
export function ScreenBuilding({ state, onAnswerConflict, onContinueToMeetBrand, onRetry, onBack }: ScreenBuildingProps) {
  const logEndRef = useRef<HTMLDivElement>(null);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [state.logs.length]);

  const isDone = state.status === "done";
  const isError = state.status === "error";
  const progress = stageProgressPercent(state.activeStage, state.completedStages, isDone);
  const openConflicts = state.conflicts.filter((c) => c.status !== "resolved").length;

  const copyHex = (hex: string) => {
    void navigator.clipboard?.writeText(hex);
    setCopiedHex(hex);
    setTimeout(() => setCopiedHex((cur) => (cur === hex ? null : cur)), 1300);
  };

  return (
    <section className="animate-apple-screen mx-auto flex min-h-[calc(100vh-112px)] max-w-[1360px] flex-col px-5 py-5 sm:px-8">
      {/* Header + 4-stage horizontal progress bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#6E6E73]">
            <span
              className={`h-2 w-2 rounded-full ${
                isDone ? "bg-[#34C759]" : isError ? "bg-[#FF3B30]" : "animate-pulse bg-[#0071E3]"
              }`}
            />
            <span>
              {isDone ? "Brand home ready" : isError ? "Onboarding stopped" : `Building ${state.brandName}’s Brand home…`}
            </span>
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.035em] text-[#1D1D1F] sm:text-[38px]">
            {isDone
              ? `We know ${state.brandName}.`
              : isError
                ? `We couldn’t finish ${state.brandName}`
                : `Getting to know ${state.brandName}`}
          </h1>
        </div>

        {/* 4-stage progress bar: Identity · Voice · References · Skills */}
        <div className="apple-glass-subtle w-full rounded-2xl px-4 py-3 lg:w-[500px]">
          <div className="flex items-center justify-between gap-2">
            {ONBOARDING_STAGES.map((stage, idx) => {
              const completed = state.completedStages.includes(stage.id);
              const active = !isDone && !isError && state.activeStage === stage.id;
              return (
                <div key={stage.id} className="flex items-center gap-1.5">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold transition-all duration-300 ${
                      completed
                        ? "bg-[#34C759] text-white"
                        : active
                          ? "bg-[#0071E3] text-white shadow-[0_0_0_4px_rgba(0,113,227,0.16)]"
                          : "bg-black/[0.06] text-[#86868B]"
                    }`}
                  >
                    {completed ? "✓" : idx + 1}
                  </span>
                  <span
                    className={`text-[13px] font-medium transition-colors ${
                      completed || active ? "text-[#1D1D1F]" : "text-[#86868B]"
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
            <div
              className="h-full rounded-full bg-[#0071E3] transition-all duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>

      {/* Three-column Apple glass workspace */}
      <div className="mt-5 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Live log */}
        <div className="apple-glass flex h-[480px] flex-col rounded-[24px] p-5 lg:col-span-4 lg:h-[540px]">
          <div className="flex items-center justify-between border-b border-black/[0.05] pb-3">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${isDone ? "bg-[#34C759]" : isError ? "bg-[#FF3B30]" : "animate-pulse bg-[#0071E3]"}`}
              />
              <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">Live log</h2>
            </div>
            <span className="rounded-full bg-black/[0.045] px-2.5 py-0.5 text-[11.5px] font-medium tabular-nums text-[#6E6E73]">
              {state.logs.length} events
            </span>
          </div>

          <div className="apple-scroll mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {state.logs.map((entry) => {
              const pillStyle =
                SOURCE_PILL_COLORS[entry.source ?? "web"] ?? "bg-black/[0.04] text-[#6E6E73] border-black/[0.06]";
              const dotColor =
                entry.kind === "error"
                  ? "bg-[#FF3B30]"
                  : entry.kind === "done" || entry.kind === "file" || entry.kind === "asset"
                    ? "bg-[#34C759]"
                    : entry.kind === "conflict"
                      ? "bg-[#FF9500]"
                      : "bg-[#0071E3]";

              return (
                <div
                  key={entry.id}
                  className="animate-apple-log flex items-start gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-black/[0.02]"
                >
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {entry.source && (
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.2 text-[10.5px] font-medium ${pillStyle}`}
                        >
                          {entry.source}
                        </span>
                      )}
                      {entry.path && (
                        <span className="truncate font-mono text-[11px] text-[#6E6E73]">{entry.path}</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#1D1D1F]">{entry.message}</p>
                  </div>
                </div>
              );
            })}
            <div ref={logEndRef} />
          </div>
        </div>

        {/* CENTRE COLUMN: Live Brand Discovery Canvas */}
        <div className="apple-glass flex h-[480px] flex-col rounded-[24px] p-5 lg:col-span-5 lg:h-[540px]">
          <div className="flex items-center justify-between border-b border-black/[0.05] pb-3">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">Brand discovery</h2>
            <span className="text-[12px] text-[#6E6E73]">
              {state.swatches.length} colours · {state.fonts.length} fonts · {state.files.length} Files
            </span>
          </div>

          <div className="apple-scroll mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
            {/* Logo Showcase */}
            <div className="rounded-[20px] border border-black/[0.055] bg-[#FBFBFD] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">Logo</span>
                {state.logos.length > 0 && (
                  <span className="font-mono text-[11px] text-[#86868B]">{state.logos[0].path}</span>
                )}
              </div>
              {state.logos.length > 0 ? (
                <div className="animate-apple-pop mt-3 grid grid-cols-2 gap-2.5">
                  <div className="flex h-20 items-center justify-center rounded-2xl border border-black/[0.06] bg-white p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={state.logos[0].url}
                      alt={state.logos[0].alt ?? `${state.brandName} logo`}
                      className="max-h-12 max-w-full object-contain"
                    />
                  </div>
                  <div className="flex h-20 items-center justify-center rounded-2xl bg-[#1D1D1F] p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={state.logos[0].url}
                      alt={`${state.brandName} logo on dark`}
                      className="max-h-12 max-w-full object-contain brightness-0 invert"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex h-20 items-center justify-center rounded-2xl border border-dashed border-black/[0.08] bg-white/60 text-[13px] text-[#A1A1A6]">
                  Scanning for wordmark and logo Assets…
                </div>
              )}
            </div>

            {/* Colour Palette Swatches */}
            <div className="rounded-[20px] border border-black/[0.055] bg-[#FBFBFD] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  Colour palette
                </span>
                {copiedHex && <span className="text-[11px] font-medium text-[#0071E3]">Copied {copiedHex}</span>}
              </div>
              {state.swatches.length > 0 ? (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {state.swatches.map((swatch, idx) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => copyHex(swatch.hex)}
                      style={{ animationDelay: `${idx * 45}ms` }}
                      className="animate-apple-pop group flex flex-col overflow-hidden rounded-2xl border border-black/[0.07] bg-white text-left transition-transform hover:-translate-y-0.5"
                    >
                      <div
                        className="h-12 w-full border-b border-black/[0.05]"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <div className="px-2.5 py-2">
                        <div className="truncate text-[12.5px] font-semibold text-[#1D1D1F]">{swatch.name}</div>
                        <div className="font-mono text-[11px] text-[#86868B] group-hover:text-[#0071E3]">
                          {swatch.hex}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-24 animate-pulse rounded-2xl bg-black/[0.04]" />
                  ))}
                </div>
              )}
            </div>

            {/* Typography Specimens */}
            <div className="rounded-[20px] border border-black/[0.055] bg-[#FBFBFD] p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">Typography</span>
              {state.fonts.length > 0 ? (
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {state.fonts.map((font, idx) => (
                    <div
                      key={font.name}
                      style={{ animationDelay: `${idx * 60}ms` }}
                      className="animate-apple-pop flex items-center gap-3.5 rounded-2xl border border-black/[0.06] bg-white p-3.5"
                    >
                      <span
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#F5F5F7] text-2xl font-semibold tracking-tight text-[#1D1D1F]"
                        style={{
                          fontFamily: /mono/i.test(font.name)
                            ? `"${font.name}", var(--apple-font-mono)`
                            : `"${font.name}", var(--apple-font-sans)`,
                        }}
                      >
                        Aa
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-semibold text-[#1D1D1F]">{font.name}</div>
                        <div className="truncate text-[12px] text-[#86868B]">{font.role ?? "Brand typeface"}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-3 h-16 animate-pulse rounded-2xl bg-black/[0.04]" />
              )}
            </div>

            {/* Discovered Photos / Imagery (shown once photos arrive) */}
            {state.photos.length > 0 && (
              <div className="rounded-[20px] border border-black/[0.055] bg-[#FBFBFD] p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  Imagery & references
                </span>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {state.photos.slice(0, 4).map((photo, idx) => (
                    <div
                      key={photo.url}
                      style={{ animationDelay: `${idx * 60}ms` }}
                      className="animate-apple-pop overflow-hidden rounded-2xl border border-black/[0.06] bg-white"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.url}
                        alt={photo.alt ?? "Brand visual"}
                        className="h-24 w-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Conflict questions (at most 3) */}
        <div className="apple-glass flex h-[480px] flex-col rounded-[24px] p-5 lg:col-span-3 lg:h-[540px]">
          <div className="flex items-center justify-between border-b border-black/[0.05] pb-3">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F]">Quick questions</h2>
            <span className="rounded-full bg-black/[0.045] px-2.5 py-0.5 text-[11.5px] font-medium text-[#6E6E73]">
              {state.conflicts.length === 0
                ? "Max 3"
                : openConflicts === 0
                  ? "All settled"
                  : `${openConflicts} open`}
            </span>
          </div>

          <div className="apple-scroll mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
            {state.conflicts.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-black/[0.07] bg-[#FBFBFD]/70 p-5 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black/[0.04] text-[#86868B]">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <path d="M12 18h.01M9.1 9a3 3 0 1 1 5.4 1.8c-.7.9-1.5 1.3-2 2.2-.2.4-.5.9-.5 1.5" strokeLinecap="round" />
                  </svg>
                </div>
                <p className="mt-3 text-[13.5px] font-medium text-[#1D1D1F]">Only where Sources disagree</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#86868B]">
                  When two Sources conflict, a one-tap question appears right here — never more than three.
                </p>
              </div>
            ) : (
              state.conflicts.map((item, idx) => (
                <ConflictCard
                  key={item.question.id}
                  item={item}
                  index={idx}
                  onAnswer={(ans) => onAnswerConflict(item, ans)}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom completion bar */}
      <div className="mt-5 flex min-h-[64px] items-center justify-between">
        {isDone ? (
          <div className="animate-apple-pop apple-glass flex w-full flex-col items-start justify-between gap-3 rounded-[22px] px-6 py-3.5 sm:flex-row sm:items-center">
            <div>
              <p className="text-[15px] font-semibold text-[#1D1D1F]">
                {state.brandName}’s Brand home is ready — {state.summary.totalFiles} Files built.
              </p>
              <p className="text-[13px] text-[#6E6E73]">
                {openConflicts > 0
                  ? `${openConflicts} optional question${openConflicts > 1 ? "s" : ""} left above — settle now or continue.`
                  : "Every Conflict settled and every Rule carries its Source."}
              </p>
            </div>
            <button
              type="button"
              onClick={onContinueToMeetBrand}
              className="apple-pill-primary shrink-0 inline-flex items-center gap-2 px-6 py-2.5 text-[15px]"
            >
              <span>Meet {state.brandName}</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="animate-apple-pop apple-glass flex w-full flex-col items-start justify-between gap-3 rounded-[22px] border border-[#FF3B30]/25 px-6 py-3.5 sm:flex-row sm:items-center"
          >
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[#1D1D1F]">Onboarding didn’t finish.</p>
              <p className="text-[13px] text-[#D70015]">{state.errorMessage ?? "Something went wrong."}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={onBack} className="apple-pill-secondary px-5 py-2.5 text-[15px]">
                Change sources
              </button>
              <button type="button" onClick={onRetry} className="apple-pill-primary px-6 py-2.5 text-[15px]">
                Try again
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between px-1 text-[13px] text-[#86868B]">
            <span>Files are versioned append-only with Source tags on every Rule.</span>
            <span className="tabular-nums">{state.files.length} Files written so far</span>
          </div>
        )}
      </div>
    </section>
  );
}
