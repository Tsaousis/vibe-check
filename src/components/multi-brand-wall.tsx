"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { WallPayload } from "@/lib/wall";
import { BrandReelPlayer } from "./brand-reel-player";

interface MultiBrandWallProps {
  initialData: WallPayload;
}

export function MultiBrandWall({ initialData }: MultiBrandWallProps) {
  const [syncPlaying, setSyncPlaying] = useState(true);
  const [syncEpoch, setSyncEpoch] = useState(0);
  const [cinemaMode, setCinemaMode] = useState(false);

  const restartSynced = useCallback(() => {
    setSyncEpoch((e) => e + 1);
    setSyncPlaying(true);
  }, []);

  // Keyboard shortcuts for clean live demo & 0:00–0:10 screen recording
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;

      if (e.code === "Space") {
        // Let Space activate a focused button or link instead of toggling playback.
        if (target?.closest("button, a, [role='button']")) return;
        e.preventDefault();
        setSyncPlaying((p) => !p);
      } else if (e.key === "c" || e.key === "C") {
        setCinemaMode((m) => !m);
      } else if (e.key === "r" || e.key === "R") {
        restartSynced();
      } else if (e.key === "Escape" && cinemaMode) {
        setCinemaMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cinemaMode, restartSynced]);

  const brands = initialData.brands;
  const gridCols =
    brands.length >= 4
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      : "grid-cols-1 md:grid-cols-3";

  return (
    <div className="min-h-screen w-full bg-[#08080A] text-white selection:bg-white/20">
      {/* Subtle darkroom stage vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(255,255,255,0.045), transparent 70%)",
        }}
      />

      {/* Top chrome — hidden in Cinema mode for pure 0:00–0:10 recording */}
      {!cinemaMode ? (
        <header className="relative z-20 border-b border-white/10 bg-[#08080A]/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-4">
            {/* Left: Vibe Check mark & Brands link */}
            <div className="flex items-center gap-4">
              <Link
                href="/"
                className="inline-flex items-center gap-2 text-xs text-white/45 transition-colors hover:text-white"
              >
                <span>←</span>
                <span>Brands</span>
              </Link>
              <span className="h-3.5 w-px bg-white/12" />
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-white" />
                <span className="text-sm font-medium tracking-tight text-white">Vibe Check</span>
                <span className="rounded-full border border-white/12 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">
                  Multi-brand wall
                </span>
              </div>
            </div>

            {/* Right: Sync Play / Pause, Sync 0:00, Cinema mode */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSyncPlaying((p) => !p)}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white px-3.5 py-1.5 text-xs font-medium text-[#08080A] transition-opacity hover:opacity-90"
              >
                {syncPlaying ? (
                  <>
                    <span className="inline-flex gap-0.5">
                      <span className="h-2.5 w-[2px] bg-[#08080A]" />
                      <span className="h-2.5 w-[2px] bg-[#08080A]" />
                    </span>
                    Sync Pause
                  </>
                ) : (
                  <>
                    <span className="inline-block h-0 w-0 border-y-[4px] border-l-[6px] border-y-transparent border-l-[#08080A]" />
                    Sync Play
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={restartSynced}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs text-white/75 transition-colors hover:border-white/25 hover:text-white"
                title="Restart all reels together at 0:00 (R)"
              >
                <span>↺</span>
                <span>Sync 0:00</span>
              </button>

              <button
                type="button"
                onClick={() => setCinemaMode(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs text-white/85 transition-colors hover:border-white/25 hover:text-white"
                title="Hide chrome for pure 0:00–0:10 screen recording (C)"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white/75" />
                <span>Cinema mode</span>
              </button>
            </div>
          </div>
        </header>
      ) : (
        /* Subtle hover-only Cinema exit bar */
        <div className="fixed right-5 top-4 z-40 flex items-center gap-2 opacity-20 transition-opacity hover:opacity-100">
          <button
            type="button"
            onClick={restartSynced}
            className="rounded-full border border-white/15 bg-black/80 px-3 py-1 font-mono text-[10px] text-white/80 backdrop-blur-md hover:text-white"
          >
            ↺ 0:00
          </button>
          <button
            type="button"
            onClick={() => setSyncPlaying((p) => !p)}
            className="rounded-full border border-white/15 bg-black/80 px-3 py-1 font-mono text-[10px] text-white/80 backdrop-blur-md hover:text-white"
          >
            {syncPlaying ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            onClick={() => setCinemaMode(false)}
            className="rounded-full border border-white/15 bg-black/80 px-3 py-1 font-mono text-[10px] text-white/80 backdrop-blur-md hover:text-white"
          >
            Exit cinema (Esc)
          </button>
        </div>
      )}

      {/* Main Gallery Stage */}
      <main
        className={`relative z-10 mx-auto max-w-[1440px] px-6 ${
          cinemaMode ? "py-7" : "py-10"
        }`}
      >
        {/* Shared Brief Banner */}
        <section className={`text-center ${cinemaMode ? "mb-7" : "mb-10"}`}>
          <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-white/45">
            Same brief · Same agent · Different Brands
          </p>
          <div className="mt-3 inline-flex max-w-full flex-wrap items-center justify-center gap-2.5 rounded-full border border-white/12 bg-white/[0.03] px-5 py-2.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/40">
              Brief
            </span>
            <span className="h-3.5 w-px bg-white/12" />
            <h1
              className={`font-medium tracking-[-0.02em] text-white ${
                cinemaMode ? "text-lg sm:text-2xl" : "text-base sm:text-xl"
              }`}
            >
              &ldquo;{initialData.brief}&rdquo;
            </h1>
          </div>
        </section>

        {/* Side-by-side 9:16 Vertical Brand Reels */}
        <section
          aria-label="Multi-brand vertical outputs"
          className={`mx-auto grid gap-6 lg:gap-8 ${gridCols} ${
            brands.length <= 3 ? "max-w-[1160px]" : "max-w-[1400px]"
          }`}
        >
          {brands.map((entry) => (
            <BrandReelPlayer
              key={entry.brand}
              entry={entry}
              syncPlaying={syncPlaying}
              syncEpoch={syncEpoch}
              cinemaMode={cinemaMode}
            />
          ))}
        </section>

        {/* Subtle footer note (hidden in Cinema mode) */}
        {!cinemaMode && (
          <footer className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 font-mono text-[11px] text-white/35">
            <span>
              {brands.length} Brands · Driven directly from Brand home Files, Assets &amp; brand-police Verdicts
            </span>
            <span>Shortcuts: Space play/pause · R sync 0:00 · C cinema mode</span>
          </footer>
        )}
      </main>
    </div>
  );
}
