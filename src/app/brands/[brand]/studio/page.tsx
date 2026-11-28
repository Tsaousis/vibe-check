import Link from "next/link";

export default async function StudioPlaceholderPage({
  params,
}: {
  params: Promise<{ brand: string }>;
}) {
  const { brand } = await params;
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-12 lg:px-10">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {brand} · Studio
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">Studio</h1>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-neutral-600">
        Compare Client agent outputs side by side with brand-police Verdicts, Rule attribution, and
        Keep this / Never this feedback.
      </p>
      <div className="mt-8 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-6 py-10 text-center">
        <p className="text-sm font-medium text-neutral-900">Studio review room coming next</p>
        <p className="mt-1 text-xs text-neutral-500">
          Approved outputs saved as Exemplary work appear in Context under{" "}
          <code className="font-mono">exemplary/</code>.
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
