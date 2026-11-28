"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

interface StudioHeaderProps {
  brand: string;
  brandDisplayName: string;
  brands: string[];
  hasPersistedEvents: boolean;
  pendingProposals: number;
}

const TABS = [
  { id: "context", label: "Context", href: (b: string) => `/brands/${b}` },
  { id: "reviews", label: "Change reviews", href: (b: string) => `/brands/${b}/reviews` },
  { id: "sources", label: "Sources", href: (b: string) => `/brands/${b}/sources` },
  { id: "clients", label: "Clients", href: (b: string) => `/brands/${b}/clients` },
  { id: "references", label: "References", href: (b: string) => `/brands/${b}/references` },
  { id: "studio", label: "Studio", href: (b: string) => `/brands/${b}/studio` },
] as const;

export function StudioHeader({
  brand,
  brandDisplayName,
  brands,
  hasPersistedEvents,
  pendingProposals,
}: StudioHeaderProps) {
  const router = useRouter();

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-5">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-neutral-950 hover:text-neutral-600"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[10px] font-bold text-white">
              V
            </span>
            <span className="hidden sm:inline">Vibe Check</span>
          </Link>

          <span className="text-neutral-300">/</span>

          <div className="relative flex items-center">
            <label htmlFor="brand-switcher" className="sr-only">
              Switch Brand
            </label>
            <select
              id="brand-switcher"
              value={brand}
              onChange={(e) => router.push(`/brands/${encodeURIComponent(e.target.value)}/studio`)}
              className="cursor-pointer rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-sm font-medium text-neutral-950 transition hover:border-neutral-400 focus:border-neutral-950 focus:outline-none"
            >
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b === brand ? brandDisplayName : b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav aria-label="Brand navigation" className="flex h-full items-center gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const active = tab.id === "studio";
            return (
              <Link
                key={tab.id}
                href={tab.href(brand)}
                className={`relative flex h-full items-center gap-1.5 whitespace-nowrap px-3 text-sm transition ${
                  active
                    ? "font-medium text-neutral-950"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                {tab.label}
                {tab.id === "reviews" && pendingProposals > 0 && (
                  <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white">
                    {pendingProposals}
                  </span>
                )}
                {active && <span className="absolute inset-x-2 bottom-0 h-0.5 bg-neutral-950" />}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${
              hasPersistedEvents
                ? "border-neutral-200 bg-neutral-50 text-neutral-700"
                : "border-neutral-200 bg-white text-neutral-500"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hasPersistedEvents ? "bg-neutral-950" : "bg-neutral-400"
              }`}
            />
            {hasPersistedEvents ? "Live ClickHouse" : "Demo loop"}
          </span>
        </div>
      </div>
    </header>
  );
}
