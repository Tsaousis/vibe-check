"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { WallBrandEntry, WallScene } from "@/lib/wall";

interface BrandReelPlayerProps {
  entry: WallBrandEntry;
  syncPlaying: boolean;
  syncEpoch: number;
  cinemaMode: boolean;
}

const SERIF_STACK = 'Georgia, "Iowan Old Style", "Times New Roman", serif';
const GROTESK_STACK = '"Helvetica Neue", -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
const MONO_STACK = 'ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, monospace';

type WallVerdictValue = NonNullable<WallBrandEntry["verdict"]>["verdict"];

function verdictBadgeClasses(verdict: WallVerdictValue | null): string {
  if (verdict === null) return "border-white/15 bg-white/[0.04] text-white/55";
  if (verdict === "pass") return "border-emerald-400/25 bg-emerald-400/10 text-emerald-300";
  if (verdict === "needs_human") return "border-amber-400/25 bg-amber-400/10 text-amber-300";
  return "border-rose-400/25 bg-rose-400/10 text-rose-300";
}

function verdictDotClasses(verdict: WallVerdictValue | null): string {
  if (verdict === null) return "bg-white/40";
  if (verdict === "pass") return "bg-emerald-400";
  if (verdict === "needs_human") return "bg-amber-400";
  return "bg-rose-400";
}

function PainterlyFallbackArt({ primary, secondary }: { primary: string; secondary: string }) {
  return (
    <svg
      viewBox="0 0 360 640"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="telliSky" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#CFE1FF" />
          <stop offset="48%" stopColor="#FCFAF5" />
          <stop offset="100%" stopColor="#FF926D" stopOpacity="0.65" />
        </linearGradient>
        <radialGradient id="telliSun" cx="72%" cy="32%" r="48%">
          <stop offset="0%" stopColor={secondary} stopOpacity="0.5" />
          <stop offset="100%" stopColor={secondary} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="360" height="640" fill="url(#telliSky)" />
      <rect width="360" height="640" fill="url(#telliSun)" />
      <path
        d="M0 370 Q 95 315 190 355 T 360 330 L 360 640 L 0 640 Z"
        fill={primary}
        fillOpacity="0.14"
      />
      <path
        d="M0 430 Q 120 385 245 425 T 360 400 L 360 640 L 0 640 Z"
        fill="#304F2E"
        fillOpacity="0.22"
      />
      <path
        d="M0 500 Q 150 470 360 515 L 360 640 L 0 640 Z"
        fill="#252525"
        fillOpacity="0.12"
      />
    </svg>
  );
}

function ArbioDaylightInterior() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#EFECE6]" aria-hidden="true">
      {/* Warm architectural plaster wall depth */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(155deg, #F6F4EE 0%, #EAE5DC 56%, #DDD6C9 100%)",
        }}
      />
      {/* Tall Altbau window frame & shadow mullion */}
      <div className="absolute right-[10%] top-[12%] h-[46%] w-[46%] border border-[#121212]/12 bg-[#FBF9F5]/80">
        <div className="absolute inset-y-0 left-1/2 w-px bg-[#121212]/12" />
        <div className="absolute inset-x-0 top-[42%] h-px bg-[#121212]/12" />
      </div>
      {/* Calm moving morning sunbeam */}
      <div
        className="wall-sunbeam absolute -top-[10%] left-[12%] h-[85%] w-[52%]"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,0.68) 0%, rgba(255,248,232,0.22) 60%, rgba(255,255,255,0) 100%)",
        }}
      />
      {/* Quiet oak & architectural floor horizon — zero faces, zero alcohol */}
      <div className="absolute inset-x-0 bottom-0 h-[28%] border-t border-[#121212]/10 bg-[#E2DBD0]/80" />
      <div className="absolute bottom-[28%] left-[10%] h-[14%] w-[26%] border border-[#121212]/10 bg-[#D7CFC2]/70" />
    </div>
  );
}

function QontextMark() {
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="43" height="43" stroke="#FFFFFF" strokeWidth="1.5" />
      <rect x="11" y="11" width="24" height="24" stroke="#FFFFFF" strokeWidth="1.5" />
      <path d="M27 27L38 38" stroke="#FFFFFF" strokeWidth="1.5" />
      <rect x="19" y="19" width="8" height="8" fill="#FFFFFF" />
    </svg>
  );
}

function SceneStage({
  entry,
  scene,
  isPlaying,
}: {
  entry: WallBrandEntry;
  scene: WallScene;
  isPlaying: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [scene.assetUrl]);

  useEffect(() => {
    setLogoFailed(false);
  }, [entry.logoUrl, entry.logoDarkUrl]);

  // 1. TELLI — Warm Offwhite, luminous Hero Blue & Orange radial blooms, painterly illustrations, Tiempos editorial serif
  if (entry.themePreset === "telli") {
    const useBlueBloom = scene.index === 0 || scene.index === 3;
    const bloomPrimary = useBlueBloom ? entry.palette.accent : entry.palette.secondaryAccent;
    const bloomSecondary = useBlueBloom ? entry.palette.secondaryAccent : entry.palette.accent;

    return (
      <div
        key={scene.id}
        className={`relative flex h-full w-full flex-col justify-between overflow-hidden px-6 pb-8 pt-11 ${
          isPlaying ? "" : "wall-paused"
        }`}
        style={{ backgroundColor: entry.palette.canvas, color: entry.palette.ink }}
      >
        {/* Grainy radial bloom obeying telli identity/colors.md */}
        <div
          aria-hidden="true"
          className="wall-bloom-drift pointer-events-none absolute -right-[24%] -top-[14%] h-[68%] w-[92%] rounded-full blur-3xl"
          style={{
            background: `radial-gradient(circle, ${bloomPrimary}42 0%, ${bloomPrimary}12 52%, transparent 74%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="wall-bloom-drift pointer-events-none absolute -bottom-[18%] -left-[22%] h-[58%] w-[86%] rounded-full blur-3xl"
          style={{
            animationDelay: "-3.2s",
            background: `radial-gradient(circle, ${bloomSecondary}36 0%, ${bloomSecondary}0E 50%, transparent 74%)`,
          }}
        />

        {/* Painterly brandbook illustration background for scene 2 */}
        {scene.layout === "illustration-frame" && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {scene.assetUrl && !imgFailed ? (
              <img
                src={scene.assetUrl}
                alt={`${entry.displayName} brandbook illustration`}
                onError={() => setImgFailed(true)}
                className="wall-ken-burns h-full w-full object-cover"
              />
            ) : (
              <div className="wall-ken-burns h-full w-full">
                <PainterlyFallbackArt
                  primary={entry.palette.accent}
                  secondary={entry.palette.secondaryAccent}
                />
              </div>
            )}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(180deg, rgba(252,250,245,0.22) 0%, rgba(252,250,245,0.12) 38%, rgba(252,250,245,0.92) 76%, #FCFAF5 100%)",
              }}
            />
          </div>
        )}

        {/* Top wide-tracked eyebrow (telli typography rule: only eyebrow in capitals) */}
        <div className="wall-editorial-in relative z-10 flex items-center justify-between">
          <span
            className="text-[10px] font-medium uppercase tracking-[0.2em]"
            style={{ color: scene.layout === "illustration-frame" ? "#252525" : entry.palette.accent }}
          >
            {scene.eyebrow}
          </span>
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: bloomPrimary }}
          />
        </div>

        {/* Center / Editorial Content */}
        {scene.layout === "closing-mark" ? (
          <div className="wall-editorial-in relative z-10 my-auto flex flex-col items-center text-center">
            <div className="mb-7 flex items-center justify-center rounded-2xl bg-[#FCFAF5]/75 px-7 py-5 backdrop-blur-sm">
              {entry.logoDarkUrl && !logoFailed ? (
                <img
                  src={entry.logoDarkUrl}
                  alt="telli wordmark"
                  onError={() => setLogoFailed(true)}
                  className="h-9 w-auto object-contain"
                />
              ) : (
                <span
                  className="text-4xl tracking-[-0.04em]"
                  style={{ fontFamily: SERIF_STACK, color: entry.palette.ink }}
                >
                  telli
                </span>
              )}
            </div>
            <p
              className="max-w-[16ch] text-[26px] leading-[1.15] tracking-[-0.03em]"
              style={{ fontFamily: SERIF_STACK, fontWeight: 400 }}
            >
              {scene.headline}
            </p>
            <p className="mt-4 max-w-[26ch] text-[12px] leading-relaxed text-[#252525]/70">
              {scene.caption}
            </p>
          </div>
        ) : scene.layout === "editorial-card" ? (
          <div className="wall-editorial-in relative z-10 my-auto flex flex-col gap-5">
            <div className="overflow-hidden rounded-2xl border border-[#252525]/10 bg-[#F1EFE9] shadow-sm">
              <div className="aspect-[16/10] w-full overflow-hidden">
                {scene.assetUrl && !imgFailed ? (
                  <img
                    src={scene.assetUrl}
                    alt={`${entry.displayName} ridge illustration`}
                    onError={() => setImgFailed(true)}
                    className="wall-ken-burns h-full w-full object-cover"
                  />
                ) : (
                  <PainterlyFallbackArt
                    primary={entry.palette.accent}
                    secondary={entry.palette.secondaryAccent}
                  />
                )}
              </div>
            </div>
            <h3
              className="text-[28px] leading-[1.1] tracking-[-0.03em]"
              style={{ fontFamily: SERIF_STACK, fontWeight: 400 }}
            >
              {scene.headline}
            </h3>
            <p className="text-[13px] leading-relaxed text-[#252525]/75">{scene.caption}</p>
          </div>
        ) : (
          <div
            className={`wall-editorial-in relative z-10 flex flex-col ${
              scene.layout === "illustration-frame" ? "mt-auto" : "my-auto"
            }`}
          >
            <h3
              className="text-[31px] leading-[1.1] tracking-[-0.03em]"
              style={{ fontFamily: SERIF_STACK, fontWeight: 400 }}
            >
              {scene.headline}
            </h3>
            <p className="mt-4 max-w-[26ch] text-[13px] leading-relaxed text-[#252525]/75">
              {scene.caption}
            </p>
          </div>
        )}

        {/* Bottom warm editorial marker */}
        <div className="relative z-10 flex items-center justify-between border-t border-[#252525]/10 pt-3 text-[10px] text-[#252525]/55">
          <span>Tiempos · ABC Diatype</span>
          <span style={{ color: entry.palette.accent }}>●</span>
        </div>
      </div>
    );
  }

  // 2. ARBIO — Deep Night #121212 architectural minimalism, single surgical Arbio Lime #DDF299 accent, calm daylight interior, wordmark strictly on final frame
  if (entry.themePreset === "arbio") {
    const isDaylight = scene.layout === "daylight-frame";
    const fg = isDaylight ? "#121212" : "#FFFFFF";
    const muted = isDaylight ? "rgba(18,18,18,0.62)" : "rgba(255,255,255,0.62)";

    return (
      <div
        key={scene.id}
        className={`relative flex h-full w-full flex-col justify-between overflow-hidden px-6 pb-8 pt-11 ${
          isPlaying ? "" : "wall-paused"
        }`}
        style={{ backgroundColor: isDaylight ? "#EFECE6" : "#121212", color: fg }}
      >
        {isDaylight ? (
          <ArbioDaylightInterior />
        ) : (
          /* Quiet architectural Night structural hairlines — zero gradients, zero neon */
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="absolute inset-x-6 top-[18%] h-px bg-white/[0.08]" />
            <div className="absolute inset-x-6 bottom-[22%] h-px bg-white/[0.08]" />
            {scene.index === 2 && (
              <div className="absolute inset-x-6 top-[22%] h-[34%] rounded-xl border border-white/[0.09] bg-[#212121]/75 p-4">
                <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.16em] text-white/45">
                  <span>BERLIN · KREUZBERG</span>
                  <span>NO FACES · NO ALCOHOL</span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2">
                  {[
                    { k: "APARTMENTS", v: "2,000+" },
                    { k: "RATING", v: "4.7 / 5" },
                    { k: "CITIES", v: "05" },
                  ].map((stat) => (
                    <div key={stat.k} className="border-t border-white/10 pt-2">
                      <div className="font-mono text-[8px] tracking-[0.14em] text-white/40">{stat.k}</div>
                      <div className="mt-1 text-base font-medium tracking-tight text-white">{stat.v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Top Monument Mono uppercase eyebrow */}
        <div className="wall-editorial-in relative z-10 flex items-center justify-between">
          <span
            className="text-[10px] uppercase tracking-[0.18em]"
            style={{ fontFamily: MONO_STACK, color: muted }}
          >
            {scene.eyebrow}
          </span>
          {!isDaylight && scene.layout !== "closing-mark" && (
            <span
              className="inline-block h-1.5 w-6"
              style={{ backgroundColor: entry.palette.accent }}
            />
          )}
        </div>

        {/* Main Content */}
        {scene.layout === "closing-mark" ? (
          <div className="wall-editorial-in relative z-10 flex flex-1 flex-col justify-between pt-20">
            <div>
              <h3
                className="text-[34px] font-medium leading-[1.06] tracking-[-0.035em] text-white"
                style={{ fontFamily: GROTESK_STACK }}
              >
                {scene.headline}
              </h3>
              <p className="mt-3 text-[13px] font-medium text-white/60">{scene.caption}</p>
            </div>

            {/* Wordmark appears strictly on the last frame, bottom centre, White on Night */}
            <div className="flex flex-col items-center pb-2">
              {entry.logoUrl && !logoFailed ? (
                <img
                  src={entry.logoUrl}
                  alt="arbio wordmark"
                  onError={() => setLogoFailed(true)}
                  className="h-7 w-auto object-contain brightness-0 invert"
                />
              ) : (
                <span className="text-3xl font-semibold tracking-[-0.05em] text-white">arbio</span>
              )}
            </div>
          </div>
        ) : (
          <div
            className={`wall-editorial-in relative z-10 flex flex-col ${
              scene.index === 2 ? "mt-auto pb-2" : "my-auto"
            }`}
          >
            {/* Single surgical Arbio Lime highlight on daylight frame (Night text on Lime) */}
            {isDaylight && (
              <span
                className="mb-4 inline-flex w-fit items-center rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#121212]"
                style={{ backgroundColor: entry.palette.accent }}
              >
                Self check-in
              </span>
            )}

            <h3
              className="text-[32px] font-medium leading-[1.06] tracking-[-0.035em]"
              style={{ fontFamily: GROTESK_STACK }}
            >
              {scene.headline}
            </h3>
          </div>
        )}

        {/* Bottom-third sentence-case Inter 500 caption (never all caps) */}
        {scene.layout !== "closing-mark" && (
          <div className="relative z-10 pt-3">
            <p className="text-[13px] font-medium leading-snug" style={{ color: muted }}>
              {scene.caption}
            </p>
          </div>
        )}
      </div>
    );
  }

  // 3. QONTEXT — Stark monochrome Obsidian & Pure White Swiss grid, monospace file tree, snappy hard cuts
  if (entry.themePreset === "qontext") {
    const inverted = scene.bgHex.toUpperCase() === "#FFFFFF";
    const gridLine = inverted ? "rgba(9,9,11,0.08)" : "rgba(255,255,255,0.08)";
    const borderCol = inverted ? "rgba(9,9,11,0.18)" : "rgba(255,255,255,0.16)";
    const mutedCol = inverted ? "rgba(9,9,11,0.58)" : "rgba(255,255,255,0.55)";

    return (
      <div
        key={scene.id}
        className={`relative flex h-full w-full flex-col justify-between overflow-hidden px-5 pb-7 pt-11 ${
          isPlaying ? "" : "wall-paused"
        }`}
        style={{
          backgroundColor: scene.bgHex,
          color: scene.fgHex,
          backgroundImage: `linear-gradient(to right, ${gridLine} 1px, transparent 1px), linear-gradient(to bottom, ${gridLine} 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
        }}
      >
        {/* Swiss corner registration crosshairs */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 border"
          style={{ borderColor: borderCol }}
        />

        {/* Top technical telemetry row */}
        <div
          className="relative z-10 flex items-center justify-between border-b pb-2.5 text-[10px] uppercase tracking-[0.14em]"
          style={{ fontFamily: MONO_STACK, borderColor: borderCol, color: mutedCol }}
        >
          <span>{scene.eyebrow}</span>
          <span>0{scene.index + 1}/04</span>
        </div>

        {/* Scene-specific Swiss / Terminal layout */}
        {scene.layout === "code-terminal" ? (
          <div className="relative z-10 my-auto flex flex-col gap-4">
            <h3
              className="text-[26px] font-semibold leading-[1.08] tracking-[-0.03em]"
              style={{ fontFamily: GROTESK_STACK }}
            >
              {scene.headline}
            </h3>

            <div
              className="relative overflow-hidden border bg-[#111114] p-3.5 text-[11px] leading-relaxed"
              style={{ fontFamily: MONO_STACK, borderColor: "rgba(255,255,255,0.18)" }}
            >
              <div
                aria-hidden="true"
                className="wall-scanline pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-transparent via-white/10 to-transparent"
              />
              <div className="text-white/45">$ mcp call get_brand</div>
              <div className="mt-2 space-y-1 text-white/90">
                <div>├── brand/identity/colors.md</div>
                <div>├── brand/identity/typography.md</div>
                <div>├── brand/voice/tone.md</div>
                <div className="text-white">└── skills/qontext-tiktok/SKILL.md</div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-2 text-[10px] text-white/60">
                <span>STATUS 200 OK</span>
                <span>9ms · SOURCED</span>
              </div>
            </div>
          </div>
        ) : scene.layout === "closing-mark" ? (
          <div className="relative z-10 my-auto flex flex-col items-start gap-5 px-1">
            <QontextMark />
            <h3
              className="text-[29px] font-semibold leading-[1.06] tracking-[-0.035em]"
              style={{ fontFamily: GROTESK_STACK }}
            >
              {scene.headline}
            </h3>
            <p className="text-[12px] leading-relaxed" style={{ color: mutedCol }}>
              {scene.caption}
            </p>
          </div>
        ) : (
          <div className="relative z-10 my-auto flex flex-col gap-4 px-1">
            <div
              className="inline-flex w-fit items-center gap-2 border px-2 py-0.5 text-[9px] uppercase tracking-[0.16em]"
              style={{ fontFamily: MONO_STACK, borderColor: borderCol }}
            >
              <span>{inverted ? "MCP · <12MS · ZERO DRIFT" : "140 BPM · HARD CUT"}</span>
            </div>
            <h3
              className="text-[31px] font-semibold leading-[1.04] tracking-[-0.035em]"
              style={{ fontFamily: GROTESK_STACK }}
            >
              {scene.headline}
            </h3>
            <p
              className="text-[12px] leading-relaxed"
              style={{ fontFamily: MONO_STACK, color: mutedCol }}
            >
              {scene.caption}
            </p>
          </div>
        )}

        {/* Bottom Swiss spec line */}
        <div
          className="relative z-10 flex items-center justify-between border-t pt-2.5 text-[10px] uppercase tracking-[0.14em]"
          style={{ fontFamily: MONO_STACK, borderColor: borderCol, color: mutedCol }}
        >
          <span>QONTEXT</span>
          <span>SWISS MONO</span>
        </div>
      </div>
    );
  }

  // 4. ANY EXTRA ONBOARDED BRAND — Dynamically styled from its real ClickHouse palette, typography and Assets
  const headlineFont =
    entry.typography.headlineStyle === "editorial-serif" ? SERIF_STACK : GROTESK_STACK;

  return (
    <div
      key={scene.id}
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden px-6 pb-8 pt-11 ${
        isPlaying ? "" : "wall-paused"
      }`}
      style={{ backgroundColor: scene.bgHex, color: scene.fgHex }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-[20%] -top-[10%] h-[55%] w-[80%] rounded-full blur-3xl"
        style={{
          background: `radial-gradient(circle, ${scene.accentHex}38 0%, transparent 72%)`,
        }}
      />

      {scene.assetUrl && !imgFailed && (
        <img
          src={scene.assetUrl}
          alt=""
          aria-hidden="true"
          onError={() => setImgFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
        />
      )}

      <div className="wall-editorial-in relative z-10 flex items-center justify-between">
        <span
          className="text-[10px] uppercase tracking-[0.18em]"
          style={{ fontFamily: MONO_STACK, color: entry.palette.muted }}
        >
          {scene.eyebrow}
        </span>
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: scene.accentHex }} />
      </div>

      <div className="wall-editorial-in relative z-10 my-auto flex flex-col gap-4">
        {scene.showLogo && entry.logoUrl && !logoFailed && (
          <img
            src={entry.logoUrl}
            alt={`${entry.displayName} logo`}
            onError={() => setLogoFailed(true)}
            className="mb-2 h-8 w-auto self-start object-contain"
          />
        )}
        <h3
          className="text-[28px] font-medium leading-[1.1] tracking-[-0.03em]"
          style={{ fontFamily: headlineFont }}
        >
          {scene.headline}
        </h3>
        <p className="text-[13px] leading-relaxed" style={{ color: entry.palette.muted }}>
          {scene.caption}
        </p>
      </div>

      <div
        className="relative z-10 flex items-center justify-between border-t pt-3 text-[10px]"
        style={{ borderColor: `${scene.fgHex}1F`, color: entry.palette.muted }}
      >
        <span>{entry.typography.headlineFont}</span>
        <span>{entry.palette.accent}</span>
      </div>
    </div>
  );
}

export function BrandReelPlayer({
  entry,
  syncPlaying,
  syncEpoch,
  cinemaMode,
}: BrandReelPlayerProps) {
  const [sceneIdx, setSceneIdx] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [localPaused, setLocalPaused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [preferVideo, setPreferVideo] = useState(Boolean(entry.videoUrl));
  // Bumped on every seek, sync restart and scene end so the playback loop restarts even when sceneIdx is unchanged.
  const [playToken, setPlayToken] = useState(0);
  const progressRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const effectivePlaying = syncPlaying && !localPaused;
  const activeScene = entry.scenes[sceneIdx] ?? entry.scenes[0];
  const sceneCount = entry.scenes.length;

  // Reset synchronously when global Sync Restart is triggered
  useEffect(() => {
    progressRef.current = 0;
    setSceneIdx(0);
    setSceneProgress(0);
    setPlayToken((t) => t + 1);
    setLocalPaused(false);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
    }
  }, [syncEpoch]);

  // Synchronize HTML5 <video> if a real MP4 Asset is stored
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !preferVideo) return;
    if (effectivePlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [effectivePlaying, preferVideo, syncEpoch]);

  // Butter-smooth scene playback & Story/TikTok progress bar loop
  useEffect(() => {
    if (!effectivePlaying || (preferVideo && entry.videoUrl) || !activeScene) return;

    let rafId = 0;
    const duration = Math.max(1, activeScene.durationMs);
    const startProgress = progressRef.current;
    let startTs: number | null = null;

    const tick = (now: number) => {
      if (startTs === null) startTs = now;
      const nextProgress = startProgress + (now - startTs) / duration;
      if (nextProgress >= 1) {
        progressRef.current = 0;
        setSceneProgress(0);
        setSceneIdx((prev) => (prev + 1) % sceneCount);
        setPlayToken((t) => t + 1);
        return;
      }
      progressRef.current = nextProgress;
      setSceneProgress(nextProgress);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectivePlaying, sceneIdx, playToken, syncEpoch, preferVideo, entry.videoUrl, activeScene, sceneCount]);

  const jumpToScene = (idx: number) => {
    progressRef.current = 0;
    setSceneIdx(idx);
    setSceneProgress(0);
    setPlayToken((t) => t + 1);
  };

  const copyMcp = async () => {
    if (!entry.mcpUrl) return;
    try {
      await navigator.clipboard.writeText(entry.mcpUrl);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  };

  return (
    <article className="flex flex-col">
      {/* 9:16 Vertical Reel Monitor */}
      <div className="group relative aspect-[9/16] w-full overflow-hidden rounded-[24px] border border-white/12 bg-[#111114] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.9)] ring-1 ring-inset ring-white/[0.06]">
        {preferVideo && entry.videoUrl ? (
          <video
            ref={videoRef}
            src={entry.videoUrl}
            playsInline
            loop
            muted
            autoPlay={effectivePlaying}
            className="h-full w-full object-cover"
          />
        ) : activeScene ? (
          <SceneStage entry={entry} scene={activeScene} isPlaying={effectivePlaying} />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center px-6 text-center font-mono text-[11px] text-white/45"
            style={{ backgroundColor: entry.palette.canvas }}
          >
            No scenes yet for {entry.displayName}
          </div>
        )}

        {/* Top TikTok / Story segmented progress bar */}
        {!(preferVideo && entry.videoUrl) && activeScene && (
          <div className="absolute inset-x-4 top-3.5 z-20 flex gap-1.5">
            {entry.scenes.map((s, idx) => {
              const pct = idx < sceneIdx ? 100 : idx === sceneIdx ? Math.min(100, sceneProgress * 100) : 0;
              const darkBar =
                entry.themePreset === "telli" ||
                (entry.themePreset === "arbio" && activeScene.layout === "daylight-frame") ||
                (entry.themePreset === "qontext" && activeScene.bgHex.toUpperCase() === "#FFFFFF");

              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Jump to scene ${idx + 1} for ${entry.displayName}`}
                  onClick={() => jumpToScene(idx)}
                  className={`h-[3px] flex-1 overflow-hidden rounded-full transition-opacity ${
                    darkBar ? "bg-black/18" : "bg-white/25"
                  }`}
                >
                  <div
                    className={`h-full rounded-full ${darkBar ? "bg-black/80" : "bg-white"}`}
                    style={{ width: `${pct}%` }}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Subtle hover/focus individual playback controls (hidden in Cinema mode) */}
        {!cinemaMode && (
          <div className="absolute inset-x-3 bottom-3 z-20 flex items-center justify-between opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
            <span className="rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] text-white/85 backdrop-blur-md">
              {preferVideo && entry.videoUrl ? "MP4 · Live Asset" : `${entry.pacing.label} · ${sceneIdx + 1}/${entry.scenes.length}`}
            </span>

            <div className="flex items-center gap-1.5">
              {entry.videoUrl && (
                <button
                  type="button"
                  onClick={() => setPreferVideo((v) => !v)}
                  className="rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] text-white/85 backdrop-blur-md hover:bg-black/90"
                >
                  {preferVideo ? "Frames" : "MP4"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setLocalPaused((p) => !p)}
                aria-label={effectivePlaying ? `Pause ${entry.displayName}` : `Play ${entry.displayName}`}
                className="rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] text-white/90 backdrop-blur-md hover:bg-black/90"
              >
                {effectivePlaying ? "❚❚" : "▶"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Below-reel Brand Metadata */}
      <div className="mt-4 px-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-medium tracking-[-0.02em] text-white">{entry.displayName}</h2>
            {/* Real extracted palette swatch dots */}
            <div className="flex items-center -space-x-1" aria-label={`${entry.displayName} colour swatches`}>
              {entry.palette.swatches.slice(0, 4).map((swatch) => (
                <span
                  key={swatch.hex}
                  title={`${swatch.name} ${swatch.hex}`}
                  className="inline-block h-3.5 w-3.5 rounded-full border border-white/25"
                  style={{ backgroundColor: swatch.hex }}
                />
              ))}
            </div>
          </div>

          {/* brand-police score & Verdict badge */}
          <span
            title={entry.verdict?.summary ?? "brand-police has not checked this piece yet"}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${verdictBadgeClasses(
              entry.verdict?.verdict ?? null,
            )}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${verdictDotClasses(entry.verdict?.verdict ?? null)}`} />
            <span>
              {entry.verdict ? `${entry.verdict.score} · ${entry.verdict.verdict.replace("_", " ")}` : "not checked"}
            </span>
          </span>
        </div>

        {/* Three-word character line */}
        <p className="mt-1 text-sm text-white/55">&ldquo;{entry.characterLine}&rdquo;</p>

        {/* Studio, Brand home & expandable "Why it looks different" drawer (hidden in Cinema mode) */}
        {!cinemaMode && (
          <>
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs">
              <div className="flex items-center gap-3.5">
                {entry.studioHref && (
                  <Link
                    href={entry.studioHref}
                    className="font-medium text-white/90 transition-colors hover:text-white"
                  >
                    Inspect in Studio →
                  </Link>
                )}
                {entry.brandHomeHref && (
                  <Link
                    href={entry.brandHomeHref}
                    className="text-white/50 transition-colors hover:text-white/85"
                  >
                    Brand home
                  </Link>
                )}
                {entry.origin === "fallback" && (
                  <span className="font-mono text-[11px] text-white/40">Not onboarded yet</span>
                )}
              </div>

              <button
                type="button"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((o) => !o)}
                className="font-mono text-[11px] text-white/55 transition-colors hover:text-white"
              >
                {drawerOpen ? "Hide details −" : "Why it looks different +"}
              </button>
            </div>

            {drawerOpen && (
              <div className="mt-3 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs">
                {/* Palette */}
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                    Palette
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {entry.palette.swatches.map((swatch) => (
                      <div
                        key={swatch.hex}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/40 px-2 py-1 font-mono text-[10px] text-white/80"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-white/20"
                          style={{ backgroundColor: swatch.hex }}
                        />
                        <span>{swatch.name}</span>
                        <span className="text-white/45">{swatch.hex}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Typography */}
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                    Typography
                  </div>
                  <p className="mt-1.5 text-white/85">
                    {entry.typography.headlineFont}
                    {entry.typography.bodyFont && entry.typography.bodyFont !== entry.typography.headlineFont
                      ? ` / ${entry.typography.bodyFont}`
                      : ""}
                    {entry.typography.monoFont ? ` / ${entry.typography.monoFont}` : ""}
                  </p>
                  {entry.typography.rules[0] && (
                    <p className="mt-1 text-[11px] text-white/50">{entry.typography.rules[0]}</p>
                  )}
                </div>

                {/* Pacing */}
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                    Pacing &amp; Direction
                  </div>
                  <ul className="mt-1.5 space-y-1 text-[11px] text-white/65">
                    {entry.pacing.notes.map((note) => (
                      <li key={note}>· {note}</li>
                    ))}
                  </ul>
                </div>

                {/* Top sourced Rules */}
                {entry.topRules.length > 0 && (
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                      Sourced Rules
                    </div>
                    <ul className="mt-1.5 space-y-1.5 text-[11px] text-white/70">
                      {entry.topRules.slice(0, 3).map((r, i) => (
                        <li key={i} className="leading-snug">
                          <span>{r.text}</span>
                          {r.source && (
                            <span className="ml-1.5 font-mono text-[10px] text-white/40">
                              [{r.source}]
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* MCP endpoint URL */}
                {entry.mcpUrl && (
                <div className="border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/40">
                      MCP Endpoint
                    </span>
                    <button
                      type="button"
                      onClick={copyMcp}
                      className="font-mono text-[10px] text-white/65 hover:text-white"
                    >
                      {copiedMcp ? "Copied ✓" : "Copy URL"}
                    </button>
                  </div>
                  <code className="mt-1 block break-all rounded-lg bg-black/50 px-2.5 py-1.5 font-mono text-[10px] text-white/80">
                    {entry.mcpUrl}
                  </code>
                </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </article>
  );
}
