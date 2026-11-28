"use client";

import { useEffect, useRef, useState } from "react";
import { highlightSegments, type RedPenAnnotation, type StudioFrame, type StudioVersion } from "@/lib/studio";

interface MediaPreviewProps {
  brand: string;
  brandDisplayName: string;
  version: StudioVersion;
  logoUrl?: string;
  activeFrameIndex: number;
  onSelectFrame: (frameIndex: number) => void;
  highlightedAnnotationId: string | null;
  onSelectAnnotation?: (annotation: RedPenAnnotation) => void;
  isAfterVersion?: boolean;
  /** Frames whose previous-version red-pen issues are resolved in this version. */
  fixedFrameIndexes?: number[];
}

/** Crisp stylized scene artwork for the 9:16 storyboard player using the Brand's real palette. */
function StoryboardSceneVisual({
  frame,
  logoUrl,
  brandDisplayName,
}: {
  frame: StudioFrame;
  logoUrl?: string;
  brandDisplayName: string;
}) {
  const { bg, fg, accent } = frame.palette;

  switch (frame.visualMood) {
    case "canal":
      return (
        <div
          className="relative flex h-full w-full flex-col justify-between overflow-hidden"
          style={{
            background: `linear-gradient(180deg, #1b1917 0%, #3a2e25 46%, #18181b 72%, ${bg} 100%)`,
          }}
        >
          {/* Golden hour low sun & canal shimmer */}
          <div
            className="pointer-events-none absolute left-1/2 top-[34%] h-24 w-24 -translate-x-1/2 rounded-full blur-2xl"
            style={{ background: "rgba(251, 191, 116, 0.35)" }}
          />
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            <rect x="0" y="218" width="270" height="142" fill="#121212" opacity="0.72" />
            {/* Bridge silhouette */}
            <path d="M0 218 Q135 174 270 218 L270 232 L0 232 Z" fill="#18181b" />
            <path d="M40 218 Q135 190 230 218" fill="none" stroke="#f5d0a9" strokeWidth="1" opacity="0.35" />
            {/* Canal light reflections */}
            <line x1="92" y1="246" x2="178" y2="246" stroke="#f5d0a9" strokeWidth="1.5" opacity="0.45" />
            <line x1="108" y1="262" x2="162" y2="262" stroke="#f5d0a9" strokeWidth="1" opacity="0.32" />
            <line x1="118" y1="278" x2="152" y2="278" stroke={accent} strokeWidth="1" opacity="0.28" />
            {/* Bare winter birch branches */}
            <path d="M26 218 L22 92 M22 140 L48 118 M23 165 L5 148" stroke="#2c2c2c" strokeWidth="2.5" fill="none" />
            <path d="M244 218 L250 105 M248 148 L224 128" stroke="#2c2c2c" strokeWidth="2" fill="none" />
          </svg>
        </div>
      );

    case "doorway":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: "linear-gradient(180deg, #272320 0%, #1d1b1a 60%, #121212 100%)" }}
        >
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            {/* Warm timber apartment door */}
            <rect x="44" y="42" width="182" height="260" rx="4" fill="#3a2f28" stroke="#504238" strokeWidth="1.5" />
            <rect x="64" y="64" width="142" height="104" rx="2" fill="#2e251f" opacity="0.65" />
            {/* Stylized guest couple faces (what v1 red-pen flags) */}
            <circle cx="114" cy="146" r="24" fill="#e7d4c0" />
            <circle cx="106" cy="143" r="2.2" fill="#212121" />
            <circle cx="122" cy="143" r="2.2" fill="#212121" />
            <path d="M106 154 Q114 162 122 154" stroke="#212121" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path d="M84 226 Q114 182 144 226 Z" fill="#2c2c2c" />

            <circle cx="160" cy="154" r="22" fill="#d9c1aa" />
            <circle cx="153" cy="151" r="2.2" fill="#212121" />
            <circle cx="167" cy="151" r="2.2" fill="#212121" />
            <path d="M153 161 Q160 168 167 161" stroke="#212121" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path d="M132 226 Q160 186 190 226 Z" fill="#3f3f46" />
          </svg>
        </div>
      );

    case "keypad":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: "linear-gradient(180deg, #24211e 0%, #191817 65%, #121212 100%)" }}
        >
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            {/* Warm oak door frame */}
            <rect x="24" y="28" width="222" height="304" rx="6" fill="#2e2721" stroke="#443a31" strokeWidth="1.5" />
            {/* Matte black smart keypad */}
            <rect x="92" y="102" width="86" height="128" rx="14" fill="#121212" stroke="#3f3f46" strokeWidth="1.5" />
            {/* Unlocked Lime status dot (single brand accent!) */}
            <circle cx="135" cy="124" r="5" fill={accent} />
            {/* Keypad grid */}
            {[0, 1, 2].map((row) =>
              [0, 1, 2].map((col) => (
                <circle
                  key={`${row}-${col}`}
                  cx={113 + col * 22}
                  cy={150 + row * 22}
                  r="4"
                  fill={row === 1 && col === 1 ? accent : "#52525b"}
                />
              )),
            )}
            {/* Minimal hand silhouette tapping keypad (no faces) */}
            <path
              d="M198 292 L162 212 C158 202 146 206 149 217 L166 258 L142 192 C139 183 128 187 132 197 L154 268 L136 276 L156 320 Z"
              fill="#d6c2ae"
              opacity="0.92"
            />
          </svg>
        </div>
      );

    case "living":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: "linear-gradient(180deg, #f5f3ef 0%, #e9e5de 62%, #d8d2c7 100%)" }}
        >
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            {/* Tall Kreuzberg Altbau window + warm daylight beam */}
            <rect x="64" y="34" width="142" height="162" fill="#ffffff" stroke="#d4d4d8" strokeWidth="2" />
            <line x1="135" y1="34" x2="135" y2="196" stroke="#d4d4d8" strokeWidth="2" />
            <line x1="64" y1="112" x2="206" y2="112" stroke="#d4d4d8" strokeWidth="2" />
            <polygon points="64,196 206,196 248,295 22,295" fill="#ffffff" opacity="0.35" />
            {/* Minimalist linen sofa */}
            <rect x="44" y="216" width="182" height="52" rx="8" fill="#cfc8bc" />
            <rect x="52" y="200" width="80" height="32" rx="6" fill="#dfd9ce" />
            <rect x="138" y="200" width="80" height="32" rx="6" fill="#dfd9ce" />
            {/* Wool throw & oak coffee table */}
            <rect x="86" y="274" width="98" height="12" rx="3" fill="#8b6f56" />
          </svg>
        </div>
      );

    case "balcony-prosecco":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: "linear-gradient(180deg, #272228 0%, #3d3031 48%, #18181b 100%)" }}
        >
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            {/* Balcony railing */}
            <line x1="0" y1="242" x2="270" y2="242" stroke="#52525b" strokeWidth="3" />
            {[30, 75, 120, 165, 210, 255].map((x) => (
              <line key={x} x1={x} y1="242" x2={x} y2="310" stroke="#3f3f46" strokeWidth="2" />
            ))}
            {/* Two clinking prosecco flutes (flagged by v1 red-pen) */}
            <g transform="translate(88 112) rotate(-12)">
              <path d="M12 0 L28 0 L24 58 C23 64 17 64 16 58 Z" fill="#fef3c7" opacity="0.88" stroke="#ffffff" strokeWidth="1.5" />
              <line x1="20" y1="62" x2="20" y2="108" stroke="#e4e4e7" strokeWidth="2" />
              <line x1="8" y1="108" x2="32" y2="108" stroke="#e4e4e7" strokeWidth="2" />
            </g>
            <g transform="translate(142 110) rotate(12)">
              <path d="M12 0 L28 0 L24 58 C23 64 17 64 16 58 Z" fill="#fef3c7" opacity="0.88" stroke="#ffffff" strokeWidth="1.5" />
              <line x1="20" y1="62" x2="20" y2="108" stroke="#e4e4e7" strokeWidth="2" />
              <line x1="8" y1="108" x2="32" y2="108" stroke="#e4e4e7" strokeWidth="2" />
            </g>
            {/* Sparkle lines */}
            <line x1="135" y1="98" x2="135" y2="86" stroke="#fde68a" strokeWidth="1.5" />
            <line x1="125" y1="102" x2="117" y2="95" stroke="#fde68a" strokeWidth="1.5" />
            <line x1="145" y1="102" x2="153" y2="95" stroke="#fde68a" strokeWidth="1.5" />
          </svg>
        </div>
      );

    case "balcony-tea":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: "linear-gradient(180deg, #231f1b 0%, #3d3228 45%, #161616 100%)" }}
        >
          <div
            className="pointer-events-none absolute left-1/2 top-[30%] h-24 w-24 -translate-x-1/2 rounded-full blur-2xl"
            style={{ background: "rgba(251, 191, 116, 0.25)" }}
          />
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            {/* Warm wood balcony table */}
            <rect x="24" y="232" width="222" height="18" rx="4" fill="#574639" />
            {/* Stoneware ceramic tea mug */}
            <rect x="104" y="168" width="56" height="64" rx="10" fill="#f3efe8" stroke="#d6cfc4" strokeWidth="1.5" />
            <path d="M160 184 C178 184 178 216 160 216" fill="none" stroke="#f3efe8" strokeWidth="5" />
            {/* Gentle rising steam wisps */}
            <path d="M122 158 Q116 142 124 128" fill="none" stroke="#ffffff" strokeWidth="1.8" opacity="0.45" strokeLinecap="round" />
            <path d="M136 156 Q142 138 134 122" fill="none" stroke="#ffffff" strokeWidth="1.8" opacity="0.35" strokeLinecap="round" />
            {/* Folded linen napkin */}
            <rect x="64" y="226" width="32" height="6" rx="2" fill="#a8a29e" />
          </svg>
        </div>
      );

    case "telli-landscape":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden"
          style={{ background: `linear-gradient(180deg, #f6d9a8 0%, #e9b77d 38%, #8aa37b 70%, ${bg} 100%)` }}
        >
          <svg viewBox="0 0 270 360" className="h-full w-full" aria-hidden="true">
            <circle cx="190" cy="104" r="26" fill="#fff4dc" opacity="0.85" />
            <path d="M0 236 Q70 176 140 214 T270 196 L270 360 L0 360 Z" fill="#6f8f6a" />
            <path d="M0 270 Q90 226 170 258 T270 248 L270 360 L0 360 Z" fill="#4f6d50" />
            <path d="M118 214 L118 196 M128 216 L128 198" stroke="#252525" strokeWidth="3" strokeLinecap="round" />
            <circle cx="118" cy="190" r="5" fill="#252525" />
            <circle cx="128" cy="192" r="5" fill="#252525" />
          </svg>
        </div>
      );

    case "telli-ui":
      return (
        <div
          className="relative flex h-full w-full items-center justify-center overflow-hidden px-6"
          style={{ backgroundColor: bg }}
        >
          <div className="w-full space-y-2 rounded-2xl border border-black/10 bg-white p-3 shadow-sm">
            <div className="h-2 w-16 rounded-full" style={{ backgroundColor: accent }} />
            <div className="ml-auto w-3/4 rounded-xl px-2.5 py-1.5 text-[10px]" style={{ backgroundColor: accent, color: "#FFFFFF" }}>
              Hi, how can we help?
            </div>
            <div className="w-3/4 rounded-xl bg-neutral-100 px-2.5 py-1.5 text-[10px]" style={{ color: fg }}>
              I&apos;d like to move my appointment.
            </div>
            <div className="ml-auto w-2/3 rounded-xl px-2.5 py-1.5 text-[10px]" style={{ backgroundColor: accent, color: "#FFFFFF" }}>
              Of course. Thursday at 10?
            </div>
          </div>
        </div>
      );

    case "endcard":
    case "telli-endcard":
      return (
        <div
          className="relative flex h-full w-full flex-col items-center justify-center px-6 text-center"
          style={{ backgroundColor: bg, color: fg }}
        >
          {frame.kicker && (
            <div className="mb-4 text-[10px] font-mono uppercase tracking-[0.2em] opacity-55">
              {frame.kicker}
            </div>
          )}
          {frame.caption && (
            <div
              className="rounded-full px-4 py-1.5 text-sm font-medium tracking-tight"
              style={{ backgroundColor: accent, color: frame.visualMood === "endcard" ? "#121212" : "#FFFFFF" }}
            >
              {frame.caption}
            </div>
          )}
          <div className="mt-10 flex items-center justify-center">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt={`${brandDisplayName} wordmark`}
                className="h-6 w-auto brightness-0 invert"
              />
            ) : (
              <span className="text-xl font-semibold tracking-tight">{brandDisplayName.toLowerCase()}</span>
            )}
          </div>
        </div>
      );

    default:
      return (
        <div
          className="relative flex h-full w-full items-center justify-center px-6 text-center"
          style={{ backgroundColor: bg, color: fg }}
        >
          <p className="text-sm leading-snug opacity-80">{frame.scene}</p>
        </div>
      );
  }
}

/** Highlights offending text phrases inline with crisp red-pen styling on v1 copy. */
function HighlightedCopy({
  copy,
  annotations,
  highlightedAnnotationId,
  onSelectAnnotation,
}: {
  copy: string;
  annotations: RedPenAnnotation[];
  highlightedAnnotationId: string | null;
  onSelectAnnotation?: (ann: RedPenAnnotation) => void;
}) {
  const lines = copy.split("\n");
  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-neutral-800">
      {lines.map((line, i) => {
        if (!line.trim()) return null;
        const segments = highlightSegments(line, annotations);
        return (
          <p key={i} className="whitespace-pre-wrap">
            {segments.map((seg, j) => {
              if (!seg.ann) return <span key={j}>{seg.text}</span>;
              const ann = seg.ann;
              const isHighlighted = highlightedAnnotationId === ann.id;
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => onSelectAnnotation?.(ann)}
                  className={`inline cursor-pointer rounded px-1 py-0.5 text-left font-medium transition ${
                    isHighlighted
                      ? "bg-red-600 text-white ring-2 ring-red-400"
                      : "bg-red-50 text-red-800 underline decoration-red-500 decoration-wavy underline-offset-4 hover:bg-red-100"
                  }`}
                  title={`${ann.label} — ${ann.fix}`}
                >
                  {seg.text}
                </button>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}

export function MediaPreview({
  brandDisplayName,
  version,
  logoUrl,
  activeFrameIndex,
  onSelectFrame,
  highlightedAnnotationId,
  onSelectAnnotation,
  isAfterVersion = false,
  fixedFrameIndexes = [],
}: MediaPreviewProps) {
  const [playing, setPlaying] = useState(false);

  const frames = version.frames ?? [];
  const currentFrame = frames.find((f) => f.index === activeFrameIndex) ?? frames[0];

  // Parent callbacks are recreated every render; keep the latest in a ref so the timer isn't reset.
  const onSelectFrameRef = useRef(onSelectFrame);
  useEffect(() => {
    onSelectFrameRef.current = onSelectFrame;
  }, [onSelectFrame]);

  const framesRef = useRef(frames);
  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);
  const activeFrameRef = useRef(activeFrameIndex);
  useEffect(() => {
    activeFrameRef.current = activeFrameIndex;
  }, [activeFrameIndex]);

  const frameCount = frames.length;
  useEffect(() => {
    if (!playing || frameCount <= 1) return;
    const timer = setInterval(() => {
      const list = framesRef.current;
      const idx = list.findIndex((f) => f.index === activeFrameRef.current);
      const next = list[(idx + 1) % list.length];
      if (next) onSelectFrameRef.current(next.index);
    }, 2400);
    return () => clearInterval(timer);
  }, [playing, frameCount]);

  // 1. Video format (real MP4 OR interactive 9:16 storyboard player)
  if (version.format === "video") {
    if (version.mediaUrl) {
      return (
        <div className="flex flex-col items-center">
          <div className="relative w-full max-w-[260px] overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-950">
            <video
              controls
              playsInline
              src={version.mediaUrl}
              className="aspect-[9/16] w-full object-cover"
            />
            {version.annotations.length > 0 && (
              <div className="absolute left-2.5 top-2.5 flex flex-col gap-1">
                {version.annotations.map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={() => onSelectAnnotation?.(ann)}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium shadow-sm ${
                      highlightedAnnotationId === ann.id
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-red-300 bg-white/95 text-red-700"
                    }`}
                  >
                    ● {ann.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (currentFrame) {
      const frameAnnotations = version.annotations.filter((a) => a.frameIndex === currentFrame.index);
      const hasFrameIssue = frameAnnotations.length > 0;
      const isHighlightedFrame = frameAnnotations.some((a) => a.id === highlightedAnnotationId);

      return (
        <div className="flex flex-col items-center">
          {/* 9:16 Phone Storyboard Stage */}
          <div
            className={`relative aspect-[9/16] w-full max-w-[252px] overflow-hidden rounded-[22px] border bg-neutral-950 shadow-sm transition ${
              isHighlightedFrame
                ? "border-red-500 ring-2 ring-red-500/40"
                : hasFrameIssue
                  ? "border-red-400/90 ring-1 ring-red-400/30"
                  : "border-neutral-200"
            }`}
          >
            {/* Top TikTok-style segment scrubber */}
            <div className="absolute inset-x-3 top-3 z-20 flex gap-1">
              {frames.map((f) => {
                const segHasIssue = version.annotations.some((a) => a.frameIndex === f.index);
                const isCurrent = f.index === currentFrame.index;
                return (
                  <button
                    key={f.index}
                    type="button"
                    aria-label={`Jump to Frame ${f.index}`}
                    onClick={() => {
                      setPlaying(false);
                      onSelectFrame(f.index);
                    }}
                    className="group relative h-1.5 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/25"
                  >
                    <span
                      className={`block h-full rounded-full transition-all ${
                        segHasIssue
                          ? isCurrent
                            ? "w-full bg-red-500"
                            : "w-full bg-red-400/75"
                          : isCurrent
                            ? "w-full bg-white"
                            : f.index < currentFrame.index
                              ? "w-full bg-white/65"
                              : "w-0"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Frame timecode & badge */}
            <div className="absolute left-3 top-6 z-20 flex items-center gap-1.5">
              <span className="rounded bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 backdrop-blur-sm">
                F{currentFrame.index} · {currentFrame.timecode}
              </span>
              {isAfterVersion && fixedFrameIndexes.includes(currentFrame.index) && (
                <span className="rounded bg-[#DDF299] px-1.5 py-0.5 text-[10px] font-medium text-[#121212]">
                  Fixed
                </span>
              )}
            </div>

            {/* Scene Visual */}
            <StoryboardSceneVisual
              frame={currentFrame}
              logoUrl={logoUrl}
              brandDisplayName={brandDisplayName}
            />

            {/* Red-pen annotations pinned onto the offending frame */}
            {frameAnnotations.map((ann) => {
              const highlighted = highlightedAnnotationId === ann.id;
              return (
                <div
                  key={ann.id}
                  className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${ann.position?.x ?? 50}%`,
                    top: `${ann.position?.y ?? 42}%`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelectAnnotation?.(ann)}
                    className="group flex flex-col items-center focus:outline-none"
                  >
                    <span
                      className={`flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed transition ${
                        highlighted
                          ? "scale-110 border-red-500 bg-red-500/20"
                          : "border-red-500/90 bg-red-500/10 group-hover:scale-105"
                      }`}
                    >
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow" />
                    </span>
                    <span
                      className={`mt-1.5 max-w-[216px] rounded-md border px-2 py-1 text-center text-[11px] font-medium leading-tight shadow-md ${
                        highlighted
                          ? "border-red-600 bg-red-600 text-white"
                          : "border-red-300 bg-white/95 text-red-700"
                      }`}
                    >
                      {ann.label}
                    </span>
                  </button>
                </div>
              );
            })}

            {/* Bottom-third caption (Inter sentence case, except end card which renders its own pill) */}
            {!currentFrame.showWordmark && currentFrame.caption && (
              <div className="pointer-events-none absolute inset-x-3 bottom-4 z-10 flex flex-col items-center text-center">
                <div
                  className="rounded-lg px-3 py-1.5 text-xs font-medium tracking-tight shadow-sm backdrop-blur-sm"
                  style={{
                    backgroundColor:
                      currentFrame.palette.bg === "#F3F3F3"
                        ? "rgba(18,18,18,0.88)"
                        : "rgba(18,18,18,0.72)",
                    color: "#FFFFFF",
                  }}
                >
                  {currentFrame.caption}
                </div>
              </div>
            )}
          </div>

          {/* Storyboard caption & scrubber bar below phone */}
          <div className="mt-3 w-full max-w-[290px]">
            <p className="min-h-[32px] text-center text-xs leading-snug text-neutral-600">
              {currentFrame.scene}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="rounded bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-700"
              >
                {playing ? "Pause" : "Play"}
              </button>

              <div className="flex items-center gap-1">
                {frames.map((f) => {
                  const hasIssue = version.annotations.some((a) => a.frameIndex === f.index);
                  const active = f.index === currentFrame.index;
                  return (
                    <button
                      key={f.index}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        onSelectFrame(f.index);
                      }}
                      className={`relative h-6 w-6 rounded text-[11px] font-mono transition ${
                        active
                          ? hasIssue
                            ? "bg-red-600 font-semibold text-white"
                            : "bg-neutral-950 font-semibold text-white"
                          : hasIssue
                            ? "border border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                            : "bg-white text-neutral-600 hover:bg-neutral-200"
                      }`}
                      title={`Frame ${f.index}: ${f.scene}`}
                    >
                      {f.index}
                    </button>
                  );
                })}
              </div>

              <span className="font-mono text-[10px] text-neutral-400">
                {currentFrame.timecode}
              </span>
            </div>
          </div>
        </div>
      );
    }
  }

  // 2. Image format
  if (version.format === "image" && version.imageUrl) {
    const isOffPalette = version.annotations.length > 0;
    return (
      <div className="flex flex-col items-center">
        <div
          className={`relative w-full max-w-[360px] overflow-hidden rounded-xl border ${
            isOffPalette ? "border-red-300 bg-neutral-950" : "border-neutral-200 bg-[#FCFAF5]"
          }`}
        >
          <div className="relative aspect-[4/3] w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={version.imageUrl}
              alt={version.imageCaption ?? `${brandDisplayName} output`}
              className={`h-full w-full object-cover ${isOffPalette ? "contrast-125 saturate-150" : ""}`}
            />
            {isOffPalette && (
              <div className="pointer-events-none absolute inset-0 bg-cyan-400/20 mix-blend-color" />
            )}
            {version.annotations.map((ann) => {
              const highlighted = highlightedAnnotationId === ann.id;
              return (
                <button
                  key={ann.id}
                  type="button"
                  onClick={() => onSelectAnnotation?.(ann)}
                  style={{
                    left: `${ann.position?.x ?? 40}%`,
                    top: `${ann.position?.y ?? 40}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-md ${
                    highlighted
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-red-300 bg-white/95 text-red-700"
                  }`}
                >
                  ● {ann.label}
                </button>
              );
            })}
          </div>
          {version.imageCaption && (
            <div
              className={`px-4 py-3 text-xs font-medium ${
                isOffPalette
                  ? "bg-cyan-400 font-mono uppercase tracking-wider text-black"
                  : "bg-[#FCFAF5] text-[#252525]"
              }`}
            >
              {version.imageCaption}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. Text / LinkedIn post format
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex items-center gap-3 border-b border-neutral-100 pb-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold uppercase text-white">
          {brandDisplayName.slice(0, 2)}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-neutral-950">{brandDisplayName}</div>
          <div className="text-xs text-neutral-400">
            LinkedIn · Drafted by {version.client}
          </div>
        </div>
      </div>

      <div className="mt-3.5">
        {version.copy ? (
          <HighlightedCopy
            copy={version.copy}
            annotations={version.annotations}
            highlightedAnnotationId={highlightedAnnotationId}
            onSelectAnnotation={onSelectAnnotation}
          />
        ) : (
          <p className="text-sm text-neutral-500">{version.summary}</p>
        )}
      </div>
    </div>
  );
}
