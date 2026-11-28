"use client";

import Link from "next/link";
import { useState } from "react";
import type { WhyChip } from "@/lib/studio";

interface WhyChipsProps {
  chips: WhyChip[];
  onHighlightAnnotation?: (annotationId: string) => void;
}

const KIND_BADGE: Record<WhyChip["kind"], { dot: string; prefix: string }> = {
  reference: { dot: "bg-neutral-950", prefix: "Reference" },
  slack: { dot: "bg-neutral-700", prefix: "Slack Rule" },
  file: { dot: "bg-neutral-400", prefix: "Brand home File" },
  direction: { dot: "bg-neutral-500", prefix: "Direction" },
  skill: { dot: "bg-neutral-800", prefix: "Skill" },
  human: { dot: "bg-neutral-600", prefix: "Human" },
  "never-this": { dot: "bg-red-500", prefix: "v1 Red-pen Fix" },
};

export function WhyChips({ chips, onHighlightAnnotation }: WhyChipsProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  if (chips.length === 0) return null;

  const activeChip = chips.find((c) => c.id === activeId);

  return (
    <section
      aria-label="Why it looks like this"
      className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Why it looks like this
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            Every creative choice traced to its Rule, Reference, or Slack decision. Hover or click to inspect.
          </p>
        </div>
        <span className="font-mono text-[11px] text-neutral-400">
          {chips.length} traced source{chips.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {chips.map((chip) => {
          const style = KIND_BADGE[chip.kind];
          const isOpen = activeId === chip.id;

          if (chip.kind === "never-this" && chip.annotationId) {
            return (
              <button
                key={chip.id}
                type="button"
                onMouseEnter={() => setActiveId(chip.id)}
                onFocus={() => setActiveId(chip.id)}
                onClick={() => {
                  setActiveId(chip.id);
                  onHighlightAnnotation?.(chip.annotationId!);
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs transition ${
                  isOpen
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-red-200 bg-red-50/80 text-red-700 hover:border-red-400 hover:bg-red-100"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isOpen ? "bg-white" : style.dot}`} />
                {chip.label}
              </button>
            );
          }

          if (chip.href) {
            return (
              <Link
                key={chip.id}
                href={chip.href}
                onMouseEnter={() => setActiveId(chip.id)}
                onFocus={() => setActiveId(chip.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs transition ${
                  isOpen
                    ? "border-neutral-950 bg-neutral-950 text-white"
                    : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-900"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isOpen ? "bg-white" : style.dot}`} />
                {chip.label}
              </Link>
            );
          }

          return (
            <button
              key={chip.id}
              type="button"
              onMouseEnter={() => setActiveId(chip.id)}
              onClick={() => setActiveId(chip.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs transition ${
                isOpen
                  ? "border-neutral-950 bg-neutral-950 text-white"
                  : "border-neutral-200 bg-white text-neutral-800 hover:border-neutral-900"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isOpen ? "bg-white" : style.dot}`} />
              {chip.label}
            </button>
          );
        })}
      </div>

      {activeChip && (
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-mono font-medium text-neutral-950">{activeChip.label}</span>
              <span className="text-neutral-400">·</span>
              <span className="text-neutral-500">{activeChip.detail}</span>
            </div>
            {activeChip.quote && (
              <p className="mt-1 leading-relaxed text-neutral-700">{activeChip.quote}</p>
            )}
          </div>
          {activeChip.href ? (
            <Link
              href={activeChip.href}
              className="shrink-0 rounded-md border border-neutral-200 px-2.5 py-1 font-medium text-neutral-900 hover:border-neutral-950"
            >
              Open File →
            </Link>
          ) : activeChip.annotationId ? (
            <button
              type="button"
              onClick={() => onHighlightAnnotation?.(activeChip.annotationId!)}
              className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-700 hover:border-red-400"
            >
              Jump to v1 issue ↑
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
