"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { FileVersion } from "@/domain";
import { DiffView } from "./diff-view";

interface VersionHistoryProps {
  brand: string;
  path: string;
  currentVersion: number;
  /** Versions sorted newest-first (as returned by store.fileHistory). */
  versions: FileVersion[];
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function VersionHistory({ brand, path, currentVersion, versions }: VersionHistoryProps) {
  const latest = versions[0]?.version ?? currentVersion;
  const previous = versions[1]?.version ?? latest;

  const [fromVer, setFromVer] = useState<number>(previous);
  const [toVer, setToVer] = useState<number>(latest);

  const byVersion = useMemo(() => new Map(versions.map((v) => [v.version, v])), [versions]);
  const fromFile = byVersion.get(fromVer);
  const toFile = byVersion.get(toVer);

  return (
    <section className="mt-10 border-t border-neutral-100 pt-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wider text-neutral-400">Version history</h3>
          <p className="mt-1 text-xs text-neutral-500">
            {versions.length} {versions.length === 1 ? "Version" : "Versions"} of <span className="font-mono">{path}</span>
          </p>
        </div>

        {versions.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-neutral-400">Diff</span>
            <select
              aria-label="Base version"
              value={fromVer}
              onChange={(e) => setFromVer(Number(e.target.value))}
              className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-xs text-neutral-800"
            >
              {versions.map((v) => (
                <option key={v.version} value={v.version}>
                  v{v.version}
                </option>
              ))}
            </select>
            <span className="text-neutral-400">→</span>
            <select
              aria-label="Target version"
              value={toVer}
              onChange={(e) => setToVer(Number(e.target.value))}
              className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-xs text-neutral-800"
            >
              {versions.map((v) => (
                <option key={v.version} value={v.version}>
                  v{v.version}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <ul className="mt-4 divide-y divide-neutral-100 rounded-xl border border-neutral-100">
        {versions.map((v) => {
          const isViewing = v.version === currentVersion;
          return (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/brands/${brand}?path=${encodeURIComponent(v.path)}&version=${v.version}`}
                  className={`rounded px-1.5 py-0.5 font-mono text-xs font-medium ${
                    isViewing ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"
                  }`}
                >
                  v{v.version}
                </Link>
                <span className="font-medium text-neutral-800">{v.author}</span>
                <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-neutral-600">
                  {v.deleted ? "deleted" : v.source}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-neutral-400">
                <time dateTime={v.ts}>{formatTime(v.ts)}</time>
                {versions.length >= 2 && v.version !== toVer && (
                  <button
                    type="button"
                    onClick={() => {
                      setFromVer(Math.min(v.version, toVer));
                      setToVer(Math.max(v.version, toVer));
                    }}
                    className="text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
                  >
                    Compare
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {versions.length >= 2 && fromFile && toFile && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-xs text-neutral-500">
            <span>
              Comparing <span className="font-mono font-medium text-neutral-800">v{fromFile.version}</span> ({fromFile.source}) →{" "}
              <span className="font-mono font-medium text-neutral-800">v{toFile.version}</span> ({toFile.source})
            </span>
          </div>
          <DiffView
            before={fromFile.content}
            after={toFile.content}
            compact={false}
            emptyLabel={`v${fromFile.version} and v${toFile.version} have identical content.`}
          />
        </div>
      )}
    </section>
  );
}
