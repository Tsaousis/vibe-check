import Link from "next/link";

export default async function ReferencesPlaceholderPage({
  params,
}: {
  params: Promise<{ brand: string }>;
}) {
  const { brand } = await params;
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-12 lg:px-10">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {brand} · References
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">References</h1>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-neutral-600">
        Outside brands, campaigns, books, films, and philosophies this Brand borrows from — each
        with a weight, scope, and what to borrow or avoid.
      </p>
      <div className="mt-8 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-6 py-10 text-center">
        <p className="text-sm font-medium text-neutral-900">References scout &amp; controls coming next</p>
        <p className="mt-1 text-xs text-neutral-500">
          Inspect existing Reference Files under <code className="font-mono">references/</code> in
          Context.
        </p>
        <Link
          href={`/brands/${encodeURIComponent(brand)}`}
          className="mt-5 inline-flex items-center rounded-lg bg-neutral-950 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-neutral-800"
        >
          ← Back to Context
        </Link>
      </div>
    </main>
  );
}
