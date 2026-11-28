"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AssetMeta, FileFrontmatter } from "@/domain";
import {
  parseColorsFile,
  parseImageryFile,
  parseLogoFile,
  parseReadmeFile,
  parseTypographyFile,
  type ColorSwatch,
  type ImageryAssetItem,
  type LogoAssetItem,
  type TypeRole,
} from "@/lib/brand-home-parser";
import { ConfidenceDot } from "./confidence-dot";
import { InlineMarkdown } from "./inline-markdown";
import { MarkdownRenderer } from "./markdown-renderer";
import { RuleList } from "./rule-list";
import { SourceChips } from "./source-chips";

type SurfaceMode = "light" | "neutral" | "dark";

/* -------------------------------------------------------------------------- */
/*                                 COLORS VIEW                                */
/* -------------------------------------------------------------------------- */

function SwatchCard({ swatch }: { swatch: ColorSwatch }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(swatch.hex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white transition-colors hover:border-neutral-400">
      {/* Real Brand colour swatch — the ONLY colour on screen */}
      <div
        className={`relative h-28 w-full ${swatch.isLight ? "border-b border-neutral-200" : "border-b border-neutral-900/10"}`}
        style={{ backgroundColor: swatch.hex }}
      >
        <button
          type="button"
          onClick={handleCopy}
          title={`Copy ${swatch.hex}`}
          className={`absolute right-2.5 bottom-2.5 rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
            swatch.isLight
              ? "border border-neutral-900/15 bg-white/90 text-neutral-900 hover:bg-white"
              : "border border-white/20 bg-black/40 text-white backdrop-blur-xs hover:bg-black/60"
          }`}
        >
          {copied ? "Copied" : swatch.hex}
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-semibold text-neutral-950">{swatch.name}</h3>
            <ConfidenceDot confidence={swatch.confidence} />
          </div>
          {swatch.use && (
            <p className="text-xs leading-relaxed text-neutral-600">{swatch.use}</p>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-medium text-neutral-400">
              <span>{swatch.shareExplicit ? "Usage share" : "Role balance"}</span>
              <span className="font-mono">{swatch.sharePercent}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-neutral-900"
                style={{ width: `${Math.min(100, Math.max(4, swatch.sharePercent))}%` }}
              />
            </div>
          </div>

          {swatch.sources.length > 0 && (
            <div className="pt-0.5">
              <SourceChips sources={swatch.sources} />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export function ColorsView({
  body,
  brand,
  frontmatter,
  availablePaths,
}: {
  body: string;
  brand: string;
  frontmatter: FileFrontmatter;
  availablePaths: string[];
}) {
  const parsed = parseColorsFile(body, frontmatter);
  const totalShare = parsed.swatches.reduce((sum, s) => sum + s.sharePercent, 0) || 1;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-950">{parsed.title}</h1>
        <span className="font-mono text-xs text-neutral-500">
          {parsed.swatches.length} {parsed.swatches.length === 1 ? "colour" : "colours"}
        </span>
      </div>

      {parsed.swatches.length > 0 && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-neutral-200 bg-white">
              {parsed.swatches.map((s, i) => (
                <div
                  key={`${s.hex}-${i}`}
                  title={`${s.name} · ${s.hex} (${s.sharePercent}%)`}
                  style={{
                    backgroundColor: s.hex,
                    width: `${(s.sharePercent / totalShare) * 100}%`,
                  }}
                  className={i > 0 ? "border-l border-neutral-900/10" : ""}
                />
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>{parsed.hasExplicitShares ? "Palette share" : "Palette balance"}</span>
              <span>Click any hex code to copy</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {parsed.swatches.map((swatch, idx) => (
              <SwatchCard key={`${swatch.hex}-${swatch.name}-${idx}`} swatch={swatch} />
            ))}
          </div>
        </div>
      )}

      {parsed.rules.length > 0 && (
        <RuleList rules={parsed.rules} brand={brand} availablePaths={availablePaths} title="Rules" />
      )}

      {parsed.remainingBlocks.length > 0 && (
        <MarkdownRenderer
          blocks={parsed.remainingBlocks}
          brand={brand}
          availablePaths={availablePaths}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                              TYPOGRAPHY VIEW                               */
/* -------------------------------------------------------------------------- */

function fontStackForRole(role: TypeRole): string {
  const primary = role.cssFamily
    ? `"${role.cssFamily}", "${role.fontFamily}"`
    : `"${role.fontFamily}"`;
  switch (role.classification) {
    case "serif":
      return `${primary}, Georgia, "Times New Roman", serif`;
    case "mono":
      return `${primary}, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    case "display":
    case "sans":
    default:
      return `${primary}, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif`;
  }
}

function specimenSampleForRole(role: TypeRole, sampleQuotes: string[], brand: string): string {
  if (role.classification === "display" || role.classification === "serif") {
    return (
      sampleQuotes[0] ??
      `${brand.charAt(0).toUpperCase() + brand.slice(1)}. Built with intention.`
    );
  }
  if (role.classification === "mono") {
    return "01 · LABELS · NUMBERS · EYEBROWS · 2,000+";
  }
  return (
    sampleQuotes[1] ??
    "Clear, legible running copy and interface text designed to stay out of the way of the Brand."
  );
}

export function TypographyView({
  body,
  brand,
  frontmatter,
  availablePaths,
}: {
  body: string;
  brand: string;
  frontmatter: FileFrontmatter;
  availablePaths: string[];
}) {
  const parsed = parseTypographyFile(body, frontmatter);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-950">{parsed.title}</h1>
        <span className="font-mono text-xs text-neutral-500">
          {parsed.roles.length} {parsed.roles.length === 1 ? "typeface" : "typefaces"}
        </span>
      </div>

      {parsed.roles.length > 0 && (
        <div className="space-y-4">
          {parsed.roles.map((role, idx) => {
            const fontFamily = fontStackForRole(role);
            const sampleText = specimenSampleForRole(role, parsed.sampleQuotes, brand);

            return (
              <article
                key={`${role.fontFamily}-${idx}`}
                className="overflow-hidden rounded-xl border border-neutral-200 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 bg-neutral-50/70 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <ConfidenceDot confidence={role.confidence} />
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
                      {role.role}
                    </span>
                    <span className="text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm font-semibold text-neutral-950">{role.fontFamily}</span>
                    {role.cssFamily && (
                      <code className="rounded bg-neutral-200/70 px-1.5 py-0.5 font-mono text-[11px] text-neutral-700">
                        {role.cssFamily}
                      </code>
                    )}
                  </div>
                  <SourceChips sources={role.sources} />
                </div>

                <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-[180px_1fr] md:items-end">
                  <div className="space-y-1 border-b border-neutral-100 pb-4 md:border-r md:border-b-0 md:pr-6 md:pb-0">
                    <div
                      style={{ fontFamily }}
                      className={`text-5xl leading-none text-neutral-950 ${
                        role.classification === "display"
                          ? "font-medium tracking-[-0.04em]"
                          : role.classification === "serif"
                            ? "font-normal tracking-[-0.02em]"
                            : role.classification === "mono"
                              ? "text-4xl font-normal tracking-tight"
                              : "font-normal tracking-[-0.02em]"
                      }`}
                    >
                      Aa
                    </div>
                    <div style={{ fontFamily }} className="pt-2 text-xs tracking-wide text-neutral-400">
                      Aa Bb Cc · 0123456789
                    </div>
                  </div>

                  <div className="min-w-0 space-y-2.5">
                    <div
                      style={{ fontFamily }}
                      className={
                        role.classification === "display"
                          ? "text-3xl font-medium tracking-[-0.03em] leading-[1.1] text-neutral-950 sm:text-4xl"
                          : role.classification === "serif"
                            ? "text-3xl font-normal tracking-[-0.015em] leading-[1.18] text-neutral-950 sm:text-4xl"
                            : role.classification === "mono"
                              ? "text-sm tracking-[0.14em] uppercase text-neutral-900"
                              : "text-lg leading-relaxed text-neutral-800"
                      }
                    >
                      {sampleText}
                    </div>
                    {role.notes && (
                      <p className="text-xs leading-relaxed text-neutral-500">{role.notes}</p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {parsed.rules.length > 0 && (
        <RuleList rules={parsed.rules} brand={brand} availablePaths={availablePaths} title="Rules" />
      )}

      {parsed.remainingBlocks.length > 0 && (
        <MarkdownRenderer
          blocks={parsed.remainingBlocks}
          brand={brand}
          availablePaths={availablePaths}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  LOGO VIEW                                 */
/* -------------------------------------------------------------------------- */

function LogoAssetCard({
  asset,
  globalSurface,
}: {
  asset: LogoAssetItem;
  globalSurface: SurfaceMode | "auto";
}) {
  // A per-card choice overrides the global surface until the global surface changes again.
  const [override, setOverride] = useState<{ global: SurfaceMode | "auto"; mode: SurfaceMode } | null>(null);
  const baseSurface: SurfaceMode = globalSurface === "auto" ? asset.defaultSurface : globalSurface;
  const surface: SurfaceMode = override && override.global === globalSurface ? override.mode : baseSurface;

  const stageBg =
    surface === "dark"
      ? "bg-[#121212]"
      : surface === "neutral"
        ? "bg-[#F3F3F3]"
        : "bg-white";

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-100 bg-neutral-50/70 px-4 py-2.5">
        <span className="truncate text-xs font-medium text-neutral-900">{asset.alt}</span>
        <div
          className="inline-flex rounded-md border border-neutral-200 bg-white p-0.5 text-[11px]"
          role="group"
          aria-label={`Preview surface for ${asset.alt}`}
        >
          {(["light", "neutral", "dark"] as const).map((mode) => {
            const active = surface === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setOverride({ global: globalSurface, mode })}
                className={`rounded px-2 py-0.5 capitalize transition-colors ${
                  active
                    ? "bg-neutral-950 font-medium text-white"
                    : "text-neutral-500 hover:text-neutral-950"
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className={`relative flex min-h-[184px] items-center justify-center p-10 transition-colors ${stageBg}`}
      >
        <div
          className={`pointer-events-none absolute inset-4 rounded border border-dashed ${
            surface === "dark" ? "border-white/15" : "border-neutral-900/10"
          }`}
          aria-hidden="true"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={asset.url}
          alt={asset.alt}
          className="relative z-10 max-h-24 max-w-[260px] object-contain"
        />
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-neutral-200 bg-white px-4 py-2.5 text-xs">
        <code className="truncate font-mono text-[11px] text-neutral-500" title={asset.rawPath}>
          {asset.rawPath}
        </code>
        <a
          href={asset.url}
          download
          className="shrink-0 font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-2 hover:text-neutral-950 hover:decoration-neutral-900"
        >
          Download
        </a>
      </div>
    </article>
  );
}

export function LogoView({
  body,
  brand,
  brandAssets,
  frontmatter,
  availablePaths,
}: {
  body: string;
  brand: string;
  brandAssets: AssetMeta[];
  frontmatter: FileFrontmatter;
  availablePaths: string[];
}) {
  const parsed = parseLogoFile(body, brand, brandAssets, frontmatter);
  const [globalSurface, setGlobalSurface] = useState<SurfaceMode | "auto">("auto");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-3xl font-semibold tracking-tight text-neutral-950">{parsed.title}</h1>
          <span className="font-mono text-xs text-neutral-500">
            {parsed.assets.length} {parsed.assets.length === 1 ? "Asset" : "Assets"}
          </span>
        </div>

        {parsed.assets.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-neutral-500">Surface</span>
            <div className="inline-flex rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 text-xs">
              {(["auto", "light", "neutral", "dark"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGlobalSurface(mode)}
                  className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                    globalSurface === mode
                      ? "bg-neutral-950 font-medium text-white"
                      : "text-neutral-600 hover:text-neutral-950"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {parsed.assets.length > 0 && (
        <div
          className={
            parsed.assets.length === 1
              ? "grid grid-cols-1"
              : "grid grid-cols-1 gap-4 md:grid-cols-2"
          }
        >
          {parsed.assets.map((asset) => (
            <LogoAssetCard key={asset.rawPath} asset={asset} globalSurface={globalSurface} />
          ))}
        </div>
      )}

      {parsed.rules.length > 0 && (
        <RuleList rules={parsed.rules} brand={brand} availablePaths={availablePaths} title="Rules" />
      )}

      {parsed.remainingBlocks.length > 0 && (
        <MarkdownRenderer
          blocks={parsed.remainingBlocks}
          brand={brand}
          availablePaths={availablePaths}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                IMAGERY VIEW                                */
/* -------------------------------------------------------------------------- */

export function ImageryView({
  body,
  brand,
  brandAssets,
  frontmatter,
  availablePaths,
}: {
  body: string;
  brand: string;
  brandAssets: AssetMeta[];
  frontmatter: FileFrontmatter;
  availablePaths: string[];
}) {
  const parsed = parseImageryFile(body, brand, brandAssets, frontmatter);
  const [lightbox, setLightbox] = useState<ImageryAssetItem | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-950">{parsed.title}</h1>
        {parsed.assets.length > 0 && (
          <span className="font-mono text-xs text-neutral-500">
            {parsed.assets.length} {parsed.assets.length === 1 ? "Asset" : "Assets"}
          </span>
        )}
      </div>

      {parsed.assets.length > 0 && (
        <section aria-label="Brand imagery Assets" className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">
            Brand Assets
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {parsed.assets.map((asset) => (
              <figure
                key={asset.url}
                className="group overflow-hidden rounded-xl border border-neutral-200 bg-white transition-colors hover:border-neutral-400"
              >
                <button
                  type="button"
                  onClick={() => setLightbox(asset)}
                  className="block aspect-[4/3] w-full overflow-hidden bg-neutral-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-900"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={asset.url}
                    alt={asset.caption}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
                <figcaption className="space-y-1 border-t border-neutral-100 px-3.5 py-2.5">
                  <div className="truncate text-xs font-medium text-neutral-900">{asset.caption}</div>
                  <div className="flex items-center justify-between gap-2">
                    <code
                      className="truncate font-mono text-[10px] text-neutral-400"
                      title={asset.rawPath}
                    >
                      {asset.rawPath}
                    </code>
                    <a
                      href={asset.url}
                      download
                      className="shrink-0 text-[11px] text-neutral-500 underline decoration-neutral-300 underline-offset-2 hover:text-neutral-950"
                    >
                      Download
                    </a>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {parsed.rules.length > 0 && (
        <RuleList rules={parsed.rules} brand={brand} availablePaths={availablePaths} title="Rules" />
      )}

      {parsed.remainingBlocks.length > 0 && (
        <MarkdownRenderer
          blocks={parsed.remainingBlocks}
          brand={brand}
          availablePaths={availablePaths}
        />
      )}

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.caption}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-4xl overflow-hidden rounded-xl border border-neutral-800 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-neutral-200 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-neutral-950">{lightbox.caption}</div>
                <code className="block truncate font-mono text-[11px] text-neutral-500">
                  {lightbox.rawPath}
                </code>
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-400 hover:text-neutral-950"
              >
                Close
              </button>
            </div>
            <div className="flex items-center justify-center bg-neutral-100 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.url}
                alt={lightbox.caption}
                className="max-h-[72vh] max-w-full rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 README VIEW                                */
/* -------------------------------------------------------------------------- */

export function ReadmeView({
  body,
  brand,
  frontmatter,
  availablePaths,
}: {
  body: string;
  brand: string;
  frontmatter: FileFrontmatter;
  availablePaths: string[];
}) {
  const parsed = parseReadmeFile(body, availablePaths, frontmatter);

  return (
    <div className="space-y-9">
      <header className="space-y-4">
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
          New-joiner brief
        </div>
        <h1 className="text-4xl font-semibold tracking-tight text-neutral-950 sm:text-5xl">
          {parsed.title}
        </h1>
        {parsed.intro && (
          <div className="space-y-2">
            <p className="max-w-2xl text-base leading-relaxed text-neutral-700">
              <InlineMarkdown text={parsed.intro} brand={brand} availablePaths={availablePaths} />
            </p>
            {parsed.introSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <ConfidenceDot confidence={parsed.introConfidence} />
                <SourceChips sources={parsed.introSources} />
              </div>
            )}
          </div>
        )}
      </header>

      {parsed.oneLiner && (
        <section
          aria-label="The Brand in one line"
          className="rounded-xl border border-neutral-200 bg-neutral-50 px-6 py-5"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
            The Brand in one line
          </div>
          <p className="mt-2 text-2xl font-medium tracking-tight text-neutral-950 sm:text-[26px]">
            {parsed.oneLiner}
          </p>
          {parsed.oneLinerSources.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <ConfidenceDot confidence={parsed.oneLinerConfidence} />
              <SourceChips sources={parsed.oneLinerSources} />
            </div>
          )}
        </section>
      )}

      {parsed.whereToLook.length > 0 && (
        <section aria-label="Where to look" className="space-y-3.5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">
            Where to look
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {parsed.whereToLook.map((card, idx) => {
              const singlePath = card.matchedPaths.length === 1 ? card.matchedPaths[0] : undefined;

              if (singlePath) {
                return (
                  <Link
                    key={idx}
                    href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(singlePath)}`}
                    className="group flex flex-col justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-900"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs font-medium text-neutral-950">
                        {singlePath}
                      </code>
                      <span
                        className="text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-950"
                        aria-hidden="true"
                      >
                        →
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-neutral-600">{card.description}</p>
                  </Link>
                );
              }

              return (
                <div
                  key={idx}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs font-semibold text-neutral-950">
                        {card.label}
                      </code>
                      {card.primaryPath && (
                        <Link
                          href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(card.primaryPath)}`}
                          className="text-xs text-neutral-400 hover:text-neutral-950"
                          aria-label={`Open ${card.label}`}
                        >
                          Open →
                        </Link>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-neutral-600">{card.description}</p>
                  </div>

                  {card.matchedPaths.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {card.matchedPaths.map((p) => {
                        const shortLabel = p.split("/").slice(-2).join("/");
                        return (
                          <Link
                            key={p}
                            href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(p)}`}
                            className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-700 transition-colors hover:border-neutral-900 hover:bg-neutral-950 hover:text-white"
                          >
                            {shortLabel}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {parsed.always.length > 0 && (
        <section aria-label="Always" className="space-y-3.5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">
            Always
          </h2>
          <ol className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {parsed.always.map((rule, idx) => (
              <li
                key={idx}
                className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-mono text-[10px] font-medium text-white">
                    {idx + 1}
                  </span>
                  <div className="text-sm leading-relaxed text-neutral-900">
                    <InlineMarkdown text={rule.text} brand={brand} availablePaths={availablePaths} />
                  </div>
                </div>
                {rule.sources.length > 0 && (
                  <div className="flex shrink-0 items-center gap-2 pl-8 sm:pl-0">
                    <ConfidenceDot confidence={rule.confidence} />
                    <SourceChips sources={rule.sources} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {parsed.extraBlocks.length > 0 && (
        <MarkdownRenderer
          blocks={parsed.extraBlocks}
          brand={brand}
          availablePaths={availablePaths}
        />
      )}
    </div>
  );
}
