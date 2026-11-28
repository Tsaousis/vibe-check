import Link from "next/link";

export default async function ClientsPlaceholderPage({
  params,
}: {
  params: Promise<{ brand: string }>;
}) {
  const { brand } = await params;
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-12 lg:px-10">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
        {brand} · Clients
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">Clients</h1>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-neutral-600">
        Connected Client agents (Claude Desktop, Cursor, n8n), their scopes, Retrieval logs, and
        average brand-police scores.
      </p>
      <div className="mt-8 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-6 py-10 text-center">
        <p className="text-sm font-medium text-neutral-900">Client agent governance coming next</p>
        <p className="mt-1 text-xs text-neutral-500">
          Copy the Brand&apos;s MCP endpoint from the Context sidebar to connect a Client agent.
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
