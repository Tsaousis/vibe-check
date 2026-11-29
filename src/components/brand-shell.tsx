"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

interface BrandShellProps {
  brand: string;
  brands: string[];
  /** Pending Proposals, shown as a badge on the Change reviews tab. */
  pendingCount?: number;
  children: ReactNode;
}

const NAV_TABS = [
  { label: "Context", suffix: "" },
  { label: "Change reviews", suffix: "/reviews" },
  { label: "Sources", suffix: "/sources" },
  { label: "Skills", suffix: "/skills" },
  { label: "Clients", suffix: "/clients" },
  { label: "References", suffix: "/references" },
  { label: "Studio", suffix: "/studio" },
] as const;

export function BrandShell({ brand, brands, pendingCount = 0, children }: BrandShellProps) {
  const pathname = usePathname();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSwitcherOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [switcherOpen]);

  const basePath = `/brands/${encodeURIComponent(brand)}`;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-[#1F232B]">
      {/* Qontext-inspired monochrome shell with one bright blue accent. */}
      <header className="sticky top-0 z-30 border-b border-[#E9EAEB] bg-white/95 backdrop-blur-xs">
        <div className="flex min-h-14 flex-col px-4 sm:px-6 lg:h-14 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          {/* Left: Vibe Check home + Brand switcher */}
          <div className="relative z-40 flex h-14 w-full min-w-0 items-center gap-2.5 lg:h-auto lg:w-auto">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-neutral-950 transition-opacity hover:opacity-70"
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-lg bg-[#1F232B] font-mono text-[10px] font-semibold text-white"
                aria-hidden="true"
              >
                V
              </span>
              <span className="hidden sm:inline">Vibe Check</span>
            </Link>

            <span className="text-neutral-300" aria-hidden="true">
              /
            </span>

            {/* Brand switcher dropdown */}
            <div ref={switcherRef} className="relative">
              <button
                type="button"
                onClick={() => setSwitcherOpen((o) => !o)}
                aria-expanded={switcherOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-sm font-medium text-neutral-950 transition-colors hover:border-neutral-400 hover:bg-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-neutral-900"
              >
                <span className="max-w-[140px] truncate">{brand}</span>
                <svg
                  className={`h-3.5 w-3.5 text-neutral-500 transition-transform ${switcherOpen ? "rotate-180" : ""}`}
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  aria-hidden="true"
                >
                  <path d="M4.5 6.5 8 10l3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              {switcherOpen && (
                <div
                  role="menu"
                  aria-label="Switch Brand"
                  className="absolute left-0 z-50 mt-1.5 w-56 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg"
                >
                  <div className="border-b border-neutral-100 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
                    Brands
                  </div>
                  <ul className="max-h-64 overflow-y-auto py-1">
                    {brands.map((b) => {
                      const active = b === brand;
                      return (
                        <li key={b}>
                          <Link
                            role="menuitem"
                            href={`/brands/${encodeURIComponent(b)}`}
                            onClick={() => setSwitcherOpen(false)}
                            className={`flex items-center justify-between px-3 py-2 text-sm transition-colors ${
                              active
                                ? "bg-[#1F232B] font-medium text-white"
                                : "text-neutral-800 hover:bg-neutral-100"
                            }`}
                          >
                            <span className="truncate">{b}</span>
                            {active && (
                              <svg
                                className="h-3.5 w-3.5 shrink-0"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                aria-hidden="true"
                              >
                                <path
                                  d="M3.5 8.5 6.5 11.5 12.5 5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="border-t border-neutral-100 p-1">
                    <Link
                      role="menuitem"
                      href="/"
                      onClick={() => setSwitcherOpen(false)}
                      className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-950"
                    >
                      <span>All Brands</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Horizontal navigation keeps Brand operations visible at a glance. */}
          <nav aria-label="Brand home sections" className="relative z-0 -mx-4 flex h-11 w-[calc(100%+2rem)] items-center gap-0 overflow-x-auto border-t border-[#E9EAEB] px-2 sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-4 lg:mx-0 lg:h-full lg:w-auto lg:gap-1 lg:border-0 lg:px-0">
            {NAV_TABS.map((tab) => {
              const href = `${basePath}${tab.suffix}`;
              const isActive =
                tab.suffix === ""
                  ? pathname === basePath || pathname === `/brands/${brand}`
                  : pathname.startsWith(href) || pathname.startsWith(`/brands/${brand}${tab.suffix}`);

              return (
                <Link
                  key={tab.label}
                  href={href}
                  className={`relative flex h-11 shrink-0 items-center px-2.5 text-xs transition-colors sm:text-sm lg:h-14 lg:px-3 ${
                    isActive
                      ? "font-medium text-neutral-950"
                      : "text-neutral-500 hover:text-neutral-950"
                  }`}
                >
                  {tab.label}
                  {tab.suffix === "/reviews" && pendingCount > 0 && (
                    <span className="ml-1.5 rounded-md bg-[#0099FF] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#1F232B]">
                      {pendingCount}
                    </span>
                  )}
                  {isActive && (
                    <span
                      className="absolute inset-x-2 bottom-0 h-[2px] bg-[#0099FF]"
                      aria-hidden="true"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
