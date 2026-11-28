import Link from "next/link";
import { getBrandStore } from "@/brand-store";

export const dynamic = "force-dynamic";

export default async function Home() {
  const brands = await getBrandStore().listBrands();
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-5xl font-semibold tracking-tight text-[#1D1D1F]">Vibe Check</h1>
          <p className="mt-4 text-lg text-neutral-500">
            The Brand home every AI agent reads before making anything public.
          </p>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Link
            href="/wall"
            className="inline-flex items-center gap-2 rounded-full bg-neutral-900 px-5 py-3 text-[15px] font-medium tracking-[-0.01em] text-white transition-opacity hover:opacity-85"
          >
            <span>Multi-brand wall</span>
            <span aria-hidden="true">→</span>
          </Link>
          <Link
            href="/onboarding"
            className="inline-flex items-center rounded-full bg-[#0071E3] px-6 py-3 text-[15px] font-medium tracking-[-0.01em] text-white shadow-[0_2px_12px_rgba(0,113,227,0.28)] transition-all duration-200 hover:bg-[#0077ED] active:scale-[0.98]"
          >
            Onboard a brand
          </Link>
        </div>
      </div>
      <h2 className="mt-14 text-sm font-medium uppercase tracking-wider text-neutral-400">Brands</h2>
      <ul className="mt-4 divide-y divide-neutral-100 border-y border-neutral-100">
        {brands.map((b) => (
          <li key={b}>
            <Link href={`/brands/${b}`} className="block py-4 text-xl hover:text-neutral-500">
              {b}
            </Link>
          </li>
        ))}
        {brands.length === 0 && (
          <li className="py-4 text-neutral-500">
            No Brands yet.{" "}
            <Link href="/onboarding" className="font-medium text-[#0071E3] hover:underline">
              Onboard a brand
            </Link>{" "}
            or run <code>npm run seed</code>.
          </li>
        )}
      </ul>
    </main>
  );
}
