import Link from "next/link";
import { getBrandStore } from "@/brand-store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const brands = await getBrandStore().listBrands();
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-5xl font-semibold tracking-tight">Vibe Check</h1>
        <Link
          href="/wall"
          className="inline-flex items-center gap-2 rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-85"
        >
          <span>Multi-brand wall</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
      <p className="mt-4 text-lg text-neutral-500">The Brand home every AI agent reads before making anything public.</p>
      <h2 className="mt-14 text-sm font-medium uppercase tracking-wider text-neutral-400">Brands</h2>
      <ul className="mt-4 divide-y divide-neutral-100 border-y border-neutral-100">
        {brands.map((b) => (
          <li key={b}>
            <Link href={`/brands/${b}`} className="block py-4 text-xl hover:text-neutral-500">
              {b}
            </Link>
          </li>
        ))}
        {brands.length === 0 && <li className="py-4 text-neutral-500">No Brands yet. Run `npm run seed`.</li>}
      </ul>
    </main>
  );
}
