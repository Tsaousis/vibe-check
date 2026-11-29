import Link from "next/link";
import { getBrandService } from "@/brand-service";
import { SourceSyncButton } from "@/components/source-sync-button";
import type { SourceSyncStatus } from "@/domain";
import { formatTime } from "@/lib/format-time";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = {
  slack: "Slack",
  notion: "Notion",
  figma: "Figma",
  canva: "Canva",
};

function statusTone(state: SourceSyncStatus["state"]): string {
  if (state === "ok") return "bg-emerald-50 text-emerald-700";
  if (state === "partial") return "bg-amber-50 text-amber-700";
  if (state === "failed") return "bg-red-50 text-red-700";
  return "bg-neutral-100 text-neutral-500";
}

function SourceCard({ status, brand }: { status: SourceSyncStatus; brand: string }) {
  const run = status.lastRun;
  const counts = run?.counts;
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-neutral-950">{LABELS[status.kind] ?? status.kind}</h2>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${statusTone(status.state)}`}>
          {status.state}
        </span>
      </div>
      <p className="mt-3 text-xs text-neutral-500">
        {status.lastSuccessAt ? `Last successful sync ${formatTime(status.lastSuccessAt)}` : "No successful sync yet"}
      </p>
      {counts ? (
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            ["New", counts.new],
            ["Changed", counts.changed],
            ["Unchanged", counts.unchanged],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-neutral-50 px-2 py-3">
              <div className="text-lg font-semibold text-neutral-950">{value}</div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-neutral-400">{label}</div>
            </div>
          ))}
        </div>
      ) : null}
      {run?.changeReviews.length ? (
        <Link
          href={`/brands/${encodeURIComponent(brand)}/reviews`}
          className="mt-4 inline-flex text-xs font-semibold text-blue-600 hover:text-blue-800"
        >
          {run.changeReviews.length} Change Review{run.changeReviews.length === 1 ? "" : "s"} opened →
        </Link>
      ) : null}
      {run?.error ? (
        <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs leading-relaxed text-red-700">
          <div className="font-semibold">{run.error.code}</div>
          <div>{run.error.action}</div>
          {status.nextRetryAt ? <div className="mt-1 text-red-500">Next retry {formatTime(status.nextRetryAt)}</div> : null}
        </div>
      ) : null}
      {status.kind === "slack" ? <SourceSyncButton brand={brand} kind={status.kind} /> : null}
      {status.cursor ? (
        <details className="mt-4 text-xs text-neutral-500">
          <summary className="cursor-pointer font-medium text-neutral-600">Checkpoint</summary>
          <pre className="mt-2 max-h-28 overflow-auto rounded-lg bg-neutral-950 p-3 text-[10px] text-neutral-200">
            {JSON.stringify(status.cursor, null, 2)}
          </pre>
        </details>
      ) : null}
    </section>
  );
}

export default async function SourcesPage({ params }: { params: Promise<{ brand: string }> }) {
  const { brand } = await params;
  const service = getBrandService();
  const statuses = await Promise.all([
    service.slackSyncStatus(brand),
    service.sourceSyncStatus(brand, "notion"),
    service.sourceSyncStatus(brand, "figma"),
    service.sourceSyncStatus(brand, "canva"),
  ]);
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-12 lg:px-10">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {brand} · Sources
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">Source sync</h1>
      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600">
        Connected Sources append immutable evidence. New evidence opens a Change Review and never rewrites the approved Brand without a human decision.
      </p>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {statuses.map((status) => <SourceCard key={status.kind} status={status} brand={brand} />)}
      </div>
    </main>
  );
}
