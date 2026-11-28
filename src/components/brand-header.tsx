"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export type BrandNavTab = "context" | "reviews" | "sources" | "clients" | "references" | "studio";

interface BrandHeaderProps {
  brand: string;
  brandName: string;
  brands: string[];
  activeTab: BrandNavTab;
}

const TABS: { id: BrandNavTab; label: string; href: (brand: string) => string }[] = [
  { id: "context", label: "Context", href: (b) => `/brands/${b}` },
  { id: "reviews", label: "Change reviews", href: (b) => `/brands/${b}/reviews` },
  { id: "sources", label: "Sources", href: (b) => `/brands/${b}/sources` },
  { id: "clients", label: "Clients", href: (b) => `/brands/${b}/clients` },
  { id: "references", label: "References", href: (b) => `/brands/${b}/references` },
  { id: "studio", label: "Studio", href: (b) => `/brands/${b}/studio` },
];

export function BrandHeader({ brand, brandName, brands, activeTab }: BrandHeaderProps) {
  const router = useRouter();

  const handleSwitchBrand = (nextBrand: string) => {
    if (!nextBrand || nextBrand === brand) return;
    const target = TABS.find((t) => t.id === activeTab)?.href(nextBrand) ?? `/brands/${nextBrand}`;
    router.push(target);
  };

  return (
    <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex h-14 items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2 text-sm font-semibold tracking-tight text-neutral-900 hover:text-neutral-600"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[11px] font-bold text-white">
                V
              </span>
              <span>Vibe Check</span>
            </Link>
            <span className="text-neutral-300" aria-hidden="true">
              /
            </span>
            {brands.length > 1 ? (
              <label className="relative inline-flex items-center">
                <span className="sr-only">Switch Brand</span>
                <select
                  aria-label="Switch Brand"
                  value={brand}
                  onChange={(e) => handleSwitchBrand(e.target.value)}
                  className="appearance-none rounded-md border border-neutral-200 bg-neutral-50 py-1 pl-2.5 pr-7 text-sm font-medium text-neutral-900 transition hover:border-neutral-300 focus:border-neutral-900 focus:outline-none"
                >
                  {brands.map((b) => (
                    <option key={b} value={b}>
                      {b === brand ? brandName : b}
                    </option>
                  ))}
                </select>
                <svg
                  className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-neutral-500"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M4.5 6.5L8 10l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </label>
            ) : (
              <span className="text-sm font-medium text-neutral-900">{brandName}</span>
            )}
          </div>

          <div className="hidden items-center gap-2 text-xs text-neutral-500 sm:flex">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-neutral-900" aria-hidden="true" />
            <span className="font-mono">{brand}</span>
            <span>Brand home</span>
          </div>
        </div>

        <nav aria-label="Brand navigation" className="-mb-px flex items-center gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <Link
                key={tab.id}
                href={tab.href(brand)}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition ${
                  active
                    ? "border-neutral-950 font-medium text-neutral-950"
                    : "border-transparent text-neutral-500 hover:border-neutral-300 hover:text-neutral-900"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
