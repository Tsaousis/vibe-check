"use client";

import Link from "next/link";
import { useState } from "react";
import type { BrandConflict } from "@/lib/brand-home-parser";
import { SourceChips } from "./source-chips";

interface ConflictBannerProps {
  brand: string;
  conflicts: BrandConflict[];
}

export function ConflictBanner({ brand, conflicts }: ConflictBannerProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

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
                    Competing positions
                  </p>
                  <ul className="mt-3 space-y-2">
                    {conflict.options.map((opt) => (
                      <li
                        key={opt}
                        className="rounded-lg border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-700"
                      >
                        {opt}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-neutral-500">
                    Rule changes never auto-apply silently. Settling this Conflict goes through Change reviews as a
                    Proposal that a human approves.
                  </p>

                  <div className="mt-4 flex justify-end border-t border-neutral-100 pt-3">
                    <Link
                      href={`/brands/${encodeURIComponent(brand)}/reviews`}
                      className="rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-700"
                    >
                      Open Change reviews →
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
