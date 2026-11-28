"use client";

import Link from "next/link";
import { useState } from "react";
import type { BrandConflict } from "@/lib/brand-home-parser";
import { SourceChips } from "./source-chips";

interface ConflictBannerProps {
  brand: string;
  filePath: string;
  conflicts: BrandConflict[];
}

export function ConflictBanner({ brand, filePath, conflicts }: ConflictBannerProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedOption, setSelectedOption] = useState<Record<string, string>>({});
  const [customNote, setCustomNote] = useState<Record<string, string>>({});
  const [queuedIds, setQueuedIds] = useState<Record<string, string>>({});

  if (conflicts.length === 0) return null;

  return (
    <section
      aria-label="Conflicts"
      className="space-y-3"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-neutral-900 font-mono text-[11px] font-semibold text-white">
            !
          </span>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-900">
            {conflicts.length === 1 ? "1 Conflict needs human review" : `${conflicts.length} Conflicts need human review`}
          </h3>
        </div>
        <span className="text-xs text-neutral-500">
          Only a human can settle disagreeing Sources
        </span>
      </div>

      <div className="space-y-2.5">
        {conflicts.map((conflict) => {
          const isOpen = activeId === conflict.id;
          const queuedResolution = queuedIds[conflict.id];
          const chosen = selectedOption[conflict.id] ?? conflict.options[0] ?? "";
          const note = customNote[conflict.id] ?? "";

          return (
            <div
              key={conflict.id}
              className="rounded-xl border border-neutral-300 border-l-[3px] border-l-neutral-900 bg-neutral-50/70 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-neutral-900">
                      Conflict
                    </span>
                    <span className="text-sm font-semibold text-neutral-900">{conflict.title}</span>
                    {queuedResolution && (
                      <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white">
                        Drafted for Change reviews
                      </span>
                    )}
                  </div>
                  <p className="text-sm leading-relaxed text-neutral-700">{conflict.description}</p>
                  {conflict.sources.length > 0 && (
                    <div className="pt-0.5">
                      <SourceChips sources={conflict.sources} />
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveId(isOpen ? null : conflict.id)}
                  className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    isOpen
                      ? "border border-neutral-300 bg-white text-neutral-700 hover:border-neutral-900 hover:text-neutral-900"
                      : "bg-neutral-900 text-white hover:bg-neutral-700"
                  }`}
                >
                  {isOpen ? "Close" : "Resolve"}
                </button>
              </div>

              {isOpen && (
                <div className="mt-4 rounded-lg border border-neutral-200 bg-white p-4">
                  <p className="text-xs font-medium text-neutral-900">
                    Choose which Source should become the canonical Rule
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    Rule changes never auto-apply silently. Your decision is routed through Change reviews as a Proposal.
                  </p>

                  <div className="mt-3 space-y-2">
                    {conflict.options.map((opt) => {
                      const active = chosen === opt;
                      return (
                        <label
                          key={opt}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                            active
                              ? "border-neutral-900 bg-neutral-50 text-neutral-900"
                              : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`conflict-${conflict.id}`}
                            value={opt}
                            checked={active}
                            onChange={() =>
                              setSelectedOption((prev) => ({ ...prev, [conflict.id]: opt }))
                            }
                            className="mt-0.5 accent-neutral-900"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="mt-3">
                    <label
                      htmlFor={`conflict-note-${conflict.id}`}
                      className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500"
                    >
                      Optional note for Change review
                    </label>
                    <input
                      id={`conflict-note-${conflict.id}`}
                      type="text"
                      value={note}
                      onChange={(e) =>
                        setCustomNote((prev) => ({ ...prev, [conflict.id]: e.target.value }))
                      }
                      placeholder="e.g. Confirm with Head of Brand and update TikTok Skill"
                      className="mt-1.5 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-900 focus:outline-none"
                    />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setQueuedIds((prev) => ({ ...prev, [conflict.id]: note || chosen }));
                        setActiveId(null);
                      }}
                      className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-900 hover:text-neutral-900"
                    >
                      Save draft choice
                    </button>

                    <Link
                      href={`/brands/${encodeURIComponent(brand)}/reviews?file=${encodeURIComponent(filePath)}&resolution=${encodeURIComponent(note || chosen)}`}
                      className="rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-700"
                    >
                      Open in Change reviews →
                    </Link>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
