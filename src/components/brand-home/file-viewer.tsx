"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { AssetMeta, BrandFile, FileVersion } from "@/domain";
import {
  detectFileKind,
  extractConflicts,
  normalizeConfidence,
  parseMarkdownBlocks,
  splitFrontmatter,
} from "@/lib/brand-home-parser";
import { ConfidenceDot } from "./confidence-dot";
import { ConflictBanner } from "./conflict-banner";
import { MarkdownRenderer } from "./markdown-renderer";
import {
  ColorsView,
  ImageryView,
  LogoView,
  ReadmeView,
  TypographyView,
} from "./visual-renderers";

interface FileViewerProps {
  brand: string;
  file: BrandFile;
  history: FileVersion[];
  availablePaths: string[];
  brandAssets: AssetMeta[];
  initialView?: "visual" | "agent";
}

function formatDate(isoOrDate?: string): string | null {
  if (!isoOrDate) return null;
  const trimmed = String(isoOrDate).trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return trimmed;
  return d.toISOString().slice(0, 10);
}

function formatTimestamp(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("en-GB", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FileViewer({
  brand,
  file,
  history,
  availablePaths,
  brandAssets,
  initialView = "visual",
}: FileViewerProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<"visual" | "agent">(initialView);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);

  const { frontmatter: parsedFm, body } = useMemo(
    () => splitFrontmatter(file.content),
    [file.content],
  );
  const frontmatter = useMemo(
    () => ({ ...parsedFm, ...file.frontmatter }),
    [parsedFm, file.frontmatter],
  );

  const fileConfidence = normalizeConfidence(frontmatter.confidence) ?? "medium";
  const howToUse = typeof frontmatter.how_to_use === "string" ? frontmatter.how_to_use.trim() : "";
  const updatedLabel = formatDate(
    typeof frontmatter.updated === "string" ? frontmatter.updated : file.ts,
  );
  const fileKind = detectFileKind(file.path);
  const conflicts = useMemo(() => extractConflicts(body, frontmatter), [body, frontmatter]);

  const extraMeta = useMemo(() => {
    const ignored = new Set(["how_to_use", "confidence", "updated", "conflicts"]);
    return Object.entries(frontmatter).filter(
      ([key, value]) =>
        !ignored.has(key) && value !== undefined && value !== null && String(value).trim() !== "",
    );
  }, [frontmatter]);

  const genericBlocks = useMemo(
    () => (fileKind === "generic" ? parseMarkdownBlocks(body, fileConfidence) : []),
    [fileKind, body, fileConfidence],
  );

  const pathSegments = file.path.split("/");
  const latestVersion = history[0]?.version ?? file.version;
  const isViewingOlderVersion = file.version < latestVersion;
  const rawBytes = useMemo(() => new TextEncoder().encode(file.content).length, [file.content]);

  const handleCopyRaw = async () => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 1800);
    } catch {
      setCopiedRaw(false);
    }
  };

  const handleVersionChange = (nextVersion: string) => {
    const viewParam = viewMode === "agent" ? "&view=agent" : "";
    router.push(
      `/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(file.path)}&version=${encodeURIComponent(nextVersion)}${viewParam}`,
    );
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-6 py-7 lg:px-10">
      {/* Top toolbar: File path breadcrumb, Version selector, Visual | View as agent toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-center gap-1 font-mono text-sm">
            {pathSegments.map((seg, i) => {
              const isLast = i === pathSegments.length - 1;
              return (
                <span key={`${seg}-${i}`} className="flex items-center gap-1">
                  {i > 0 && <span className="text-neutral-300">/</span>}
                  <span className={isLast ? "font-medium text-neutral-950" : "text-neutral-500"}>
                    {seg}
                  </span>
                </span>
              );
            })}
          </div>

          {history.length > 1 ? (
            <select
              aria-label="Select File Version"
              value={String(file.version)}
              onChange={(e) => handleVersionChange(e.target.value)}
              className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-xs text-neutral-700 hover:border-neutral-400 focus:border-neutral-900 focus:outline-none"
            >
              {history.map((v) => (
                <option key={v.version} value={String(v.version)}>
                  v{v.version}
                  {v.version === latestVersion ? " (latest)" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-xs text-neutral-600">
              v{file.version}
            </span>
          )}

          {isViewingOlderVersion && (
            <Link
              href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(file.path)}${viewMode === "agent" ? "&view=agent" : ""}`}
              className="rounded-md border border-neutral-900 bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-900 hover:bg-neutral-100"
            >
              View latest (v{latestVersion})
            </Link>
          )}
        </div>

        {/* Monochrome Visual | View as agent toggle */}
        <div
          className="inline-flex rounded-lg border border-neutral-200 bg-neutral-100 p-0.5"
          role="tablist"
          aria-label="File view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "visual"}
            onClick={() => setViewMode("visual")}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
              viewMode === "visual"
                ? "bg-neutral-950 text-white"
                : "text-neutral-600 hover:text-neutral-950"
            }`}
          >
            Visual
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "agent"}
            onClick={() => setViewMode("agent")}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
              viewMode === "agent"
                ? "bg-neutral-950 text-white"
                : "text-neutral-600 hover:text-neutral-950"
            }`}
          >
            View as agent
          </button>
        </div>
      </div>

      {/* Main View */}
      {viewMode === "agent" ? (
        <div className="mt-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-neutral-600">
              <span className="font-mono font-medium text-neutral-950">MCP cat</span>
              <span className="text-neutral-300" aria-hidden="true">
                ·
              </span>
              <span>Exact raw Markdown received by Client agents</span>
              <span className="text-neutral-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-neutral-500">
                v{file.version} · {rawBytes} bytes
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyRaw}
              className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-400 hover:text-neutral-950"
            >
              {copiedRaw ? "Copied" : "Copy raw"}
            </button>
          </div>

          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-neutral-200 bg-neutral-50 p-6 font-mono text-[13px] leading-relaxed text-neutral-900">
            <code>{file.content}</code>
          </pre>
        </div>
      ) : (
        <div className="mt-6 space-y-7">
          {/* "How agents use this" callout box */}
          <section
            aria-label="How agents use this"
            className="rounded-xl border border-neutral-200 border-l-[3px] border-l-neutral-900 bg-neutral-50/80 px-5 py-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
                How agents use this
              </span>
              <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
                <ConfidenceDot confidence={fileConfidence} showLabel />
                {updatedLabel && (
                  <>
                    <span className="text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[11px]">Updated {updatedLabel}</span>
                  </>
                )}
              </div>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-neutral-900">
              {howToUse ||
                "Client agents read this File before creating public Brand content and cite its Rules."}
            </p>

            {extraMeta.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-200/80 pt-3">
                {extraMeta.map(([k, v]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-xs text-neutral-700"
                  >
                    <span className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                      {k}
                    </span>
                    <span className="font-medium text-neutral-900">{String(v)}</span>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Inline Conflicts */}
          {conflicts.length > 0 && (
            <ConflictBanner brand={brand} filePath={file.path} conflicts={conflicts} />
          )}

          {/* File-specific Visual Renderer */}
          {fileKind === "readme" && (
            <ReadmeView
              body={body}
              brand={brand}
              frontmatter={frontmatter}
              availablePaths={availablePaths}
            />
          )}
          {fileKind === "colors" && (
            <ColorsView
              body={body}
              brand={brand}
              frontmatter={frontmatter}
              availablePaths={availablePaths}
            />
          )}
          {fileKind === "typography" && (
            <TypographyView
              body={body}
              brand={brand}
              frontmatter={frontmatter}
              availablePaths={availablePaths}
            />
          )}
          {fileKind === "logo" && (
            <LogoView
              body={body}
              brand={brand}
              brandAssets={brandAssets}
              frontmatter={frontmatter}
              availablePaths={availablePaths}
            />
          )}
          {fileKind === "imagery" && (
            <ImageryView
              body={body}
              brand={brand}
              brandAssets={brandAssets}
              frontmatter={frontmatter}
              availablePaths={availablePaths}
            />
          )}
          {fileKind === "generic" && (
            <MarkdownRenderer
              blocks={genericBlocks}
              brand={brand}
              availablePaths={availablePaths}
            />
          )}
        </div>
      )}

      {/* Version history footer */}
      <footer className="mt-12 border-t border-neutral-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setHistoryExpanded((prev) => !prev)}
            aria-expanded={historyExpanded}
            className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-neutral-500 transition-colors hover:text-neutral-950"
          >
            <svg
              className={`h-3 w-3 transition-transform ${historyExpanded ? "rotate-90" : ""}`}
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
            >
              <path d="M6 4.5 10 8l-4 3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Version history ({history.length})
          </button>
          <div className="text-xs text-neutral-400">
            Version {file.version} · {file.author} · {file.source}
          </div>
        </div>

        {historyExpanded && (
          <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white text-xs">
            {history.map((v) => {
              const isCurrent = v.version === file.version;
              const href = `/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(v.path)}&version=${v.version}${
                viewMode === "agent" ? "&view=agent" : ""
              }`;
              return (
                <li key={v.version}>
                  <Link
                    href={href}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                      isCurrent
                        ? "bg-neutral-50 font-medium text-neutral-950"
                        : "text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                          isCurrent
                            ? "bg-neutral-950 text-white"
                            : "border border-neutral-200 bg-white text-neutral-700"
                        }`}
                      >
                        v{v.version}
                      </span>
                      <span>{v.deleted ? "deleted" : v.source}</span>
                      <span className="text-neutral-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-neutral-500">{v.author}</span>
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400">
                      {formatTimestamp(v.ts)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </footer>
    </div>
  );
}
