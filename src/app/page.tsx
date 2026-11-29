import Link from "next/link";
import { approvalState, BRAND_GRAPH_PATH } from "@/brand-service";
import { getBrandStore } from "@/brand-store";
import { parseGraph, type BrandPillar } from "@/intel/agents/onboarding";
import { ProductMark } from "@/components/product-mark";
import { TikTokDemo } from "@/components/tiktok-demo";

export const dynamic = "force-dynamic";

const pillars: { id: BrandPillar; label: string }[] = [
  { id: "dna", label: "DNA" },
  { id: "strategy", label: "Strategy" },
  { id: "identity", label: "Identity" },
  { id: "expression", label: "Expression" },
  { id: "activation", label: "Activation" },
];
const clients = ["Claude", "Cursor", "n8n", "MCP"];
const tiktokBrands = new Set([
  "aikido",
  "almedia",
  "arbio",
  "clickhouse",
  "code-berlin",
  "cortea",
  "deel",
  "distil-labs",
  "f13",
  "gradium",
  "make",
  "qontext",
  "reonic",
  "tavily",
  "telli",
]);

export default async function Home() {
  const store = getBrandStore();
  const brands = await store.listBrands();
  const featured = brands.includes("arbio") ? "arbio" : brands[0];
  const [state, graphFile] = featured
    ? await Promise.all([approvalState(store, featured), store.readFile(featured, BRAND_GRAPH_PATH)])
    : [null, null];
  const atoms = parseGraph(graphFile?.content)?.atoms ?? [];
  const counts = new Map(pillars.map((p) => [p.id, atoms.filter((a) => a.pillar === p.id).length]));
  const maxCount = Math.max(1, ...counts.values());
  return (
    <main className="min-h-screen bg-[#FAFAFA] text-[#1F232B]">
      <nav className="border-b border-[#E9EAEB] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-6 lg:px-10">
          <Link href="/" aria-label="Vibe Check home">
            <ProductMark />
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
          <h1 className="mt-6 max-w-xl text-5xl font-medium leading-[1.04] tracking-[-0.04em] text-black sm:text-6xl">
            Make content.<br /><span className="text-[#A4A7AE]">Undeniably yours.</span>
          </h1>
          <p className="mt-7 max-w-lg text-lg font-light leading-8 text-[#535862]">
            Help your agents make content that is undeniably yours. Turn scattered Brand knowledge into one living system
            every AI agent can read, follow, and improve.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/onboarding" className="inline-flex items-center gap-3 rounded-lg bg-[#1F232B] px-5 py-3 text-sm font-medium text-white transition hover:bg-[#30353F]">
              Build your Brand home <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-[20px] border border-[#D5D7DA] bg-white p-5 shadow-[0_24px_80px_rgba(31,35,43,0.08)] sm:p-8">
          <div className="absolute inset-x-0 top-0 h-1 bg-[#0099FF]" />
          <div className="flex items-center justify-between border-b border-[#E9EAEB] pb-5">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">Compiled Brand context</p>
              <p className="mt-2 text-lg font-medium tracking-[-0.025em]">{featured ?? "your-brand"} / brand</p>
            </div>
            <span className="rounded-md bg-[#E8F6FF] px-2.5 py-1 font-mono text-[10px] uppercase text-[#117595]">
              {state?.approved ? `v${state.approval?.graph_version} · approved` : featured ? "awaiting approval" : "not onboarded"}
            </span>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-5">
            {pillars.map((pillar, index) => (
              <div key={pillar.id} className="rounded-lg border border-[#E9EAEB] bg-[#FAFAFA] p-3">
                <span className="font-mono text-[10px] text-[#535862]">0{index + 1}</span>
                <p className="mt-8 text-xs font-medium">{pillar.label}</p>
                <div className="mt-2 h-1 rounded-full bg-[#E9EAEB]"><div className="h-full rounded-full bg-[#0099FF]" style={{ width: `${Math.round(((counts.get(pillar.id) ?? 0) / maxCount) * 100)}%` }} /></div>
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
              <h2 className="mt-3 text-2xl font-medium tracking-[-0.035em]">Your source of truth.</h2>
            </div>
            <span className="font-mono text-[11px] text-[#535862]">{brands.length} live</span>
          </div>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {brands.map((brand) => (
              <li key={brand}>
                <Link href={`/brands/${brand}`} className="group flex items-center justify-between rounded-xl border border-[#E9EAEB] bg-[#FAFAFA] p-5 transition hover:border-[#0099FF] hover:bg-white">
                  <div>
                    <p className="text-base font-medium capitalize tracking-[-0.02em]">{brand}</p>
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
      <TikTokDemo brands={brands.filter((brand) => tiktokBrands.has(brand))} />
    </main>
  );
}
