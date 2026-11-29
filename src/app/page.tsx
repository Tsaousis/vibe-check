import Link from "next/link";
import { getBrandStore } from "@/brand-store";

export const dynamic = "force-dynamic";

const pillars = ["DNA", "Strategy", "Identity", "Expression", "Activation"];
const clients = ["Claude", "Cursor", "n8n", "MCP"];

export default async function Home() {
  const brands = await getBrandStore().listBrands();
  return (
    <main className="min-h-screen bg-[#FAFAFA] text-[#1F232B]">
      <nav className="border-b border-[#E9EAEB] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-6 lg:px-10">
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-[-0.02em]">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F232B] text-sm text-white">V</span>
            <span>Vibe Check</span>
          </Link>
          <div className="hidden items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#535862] sm:flex">
            <span className="h-2 w-2 rounded-full bg-[#0099FF]" />
            Brand system online
          </div>
        </div>
      </nav>

      <section className="mx-auto grid max-w-[1280px] gap-14 px-6 pb-20 pt-16 lg:grid-cols-[0.86fr_1.14fr] lg:px-10 lg:pb-28 lg:pt-24">
        <div className="flex flex-col justify-center">
          <p className="font-mono text-xs uppercase tracking-[0.1em] text-[#117595]">Brand as software</p>
          <h1 className="mt-6 max-w-xl text-5xl font-semibold leading-[0.98] tracking-[-0.055em] sm:text-7xl">
            One Brand.<br />Every agent.
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-8 text-[#535862]">
            Turn scattered Brand knowledge into one living system that every AI agent can read, follow, and improve.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/onboarding" className="inline-flex items-center gap-3 rounded-lg bg-[#1F232B] px-5 py-3 text-sm font-medium text-white transition hover:bg-[#30353F]">
              Build your Brand home <span aria-hidden="true">→</span>
            </Link>
            <Link href="/wall" className="inline-flex items-center rounded-lg border border-[#D5D7DA] bg-white px-5 py-3 text-sm font-medium transition hover:border-[#A4A7AE]">
              View live Brands
            </Link>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-[20px] border border-[#D5D7DA] bg-white p-5 shadow-[0_24px_80px_rgba(31,35,43,0.08)] sm:p-8">
          <div className="absolute inset-x-0 top-0 h-1 bg-[#0099FF]" />
          <div className="flex items-center justify-between border-b border-[#E9EAEB] pb-5">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">Compiled Brand context</p>
              <p className="mt-2 text-lg font-semibold tracking-[-0.025em]">qontext / brand</p>
            </div>
            <span className="rounded-md bg-[#E8F6FF] px-2.5 py-1 font-mono text-[10px] uppercase text-[#117595]">v1 · approved</span>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-5">
            {pillars.map((pillar, index) => (
              <div key={pillar} className="rounded-lg border border-[#E9EAEB] bg-[#FAFAFA] p-3">
                <span className="font-mono text-[10px] text-[#535862]">0{index + 1}</span>
                <p className="mt-8 text-xs font-medium">{pillar}</p>
                <div className="mt-2 h-1 rounded-full bg-[#E9EAEB]"><div className="h-full rounded-full bg-[#0099FF]" style={{ width: `${82 - index * 7}%` }} /></div>
              </div>
            ))}
          </div>

          <div className="my-7 flex items-center gap-3 text-[#535862]">
            <span className="h-px flex-1 bg-[#E9EAEB]" />
            <span className="font-mono text-[10px] uppercase tracking-[0.08em]">served over MCP</span>
            <span className="h-px flex-1 bg-[#E9EAEB]" />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {clients.map((client) => (
              <div key={client} className="flex items-center gap-2 rounded-lg border border-[#E9EAEB] px-3 py-3 text-xs font-medium">
                <span className="h-2 w-2 rounded-full bg-[#0099FF]" />{client}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-[#E9EAEB] bg-white">
        <div className="mx-auto max-w-[1280px] px-6 py-14 lg:px-10">
          <div className="flex items-end justify-between gap-6">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">Brand homes</p>
              <h2 className="mt-3 text-2xl font-semibold tracking-[-0.035em]">Your source of truth.</h2>
            </div>
            <span className="font-mono text-[11px] text-[#535862]">{brands.length} live</span>
          </div>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {brands.map((brand) => (
              <li key={brand}>
                <Link href={`/brands/${brand}`} className="group flex items-center justify-between rounded-xl border border-[#E9EAEB] bg-[#FAFAFA] p-5 transition hover:border-[#0099FF] hover:bg-white">
                  <div>
                    <p className="text-base font-semibold capitalize tracking-[-0.02em]">{brand}</p>
                    <p className="mt-1 font-mono text-[10px] uppercase text-[#535862]">Context · Skills · Sources</p>
                  </div>
                  <span className="text-[#535862] transition group-hover:translate-x-1 group-hover:text-[#0099FF]">→</span>
                </Link>
              </li>
            ))}
            {brands.length === 0 && (
              <li className="rounded-xl border border-dashed border-[#D5D7DA] p-5 text-sm text-[#535862]">
                No Brands yet. <Link href="/onboarding" className="font-medium text-[#0099FF]">Onboard one now.</Link>
              </li>
            )}
          </ul>
        </div>
      </section>
    </main>
  );
}
