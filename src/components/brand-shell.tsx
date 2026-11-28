import Link from "next/link";
import type { ReactNode } from "react";

export type BrandNavTab = "context" | "reviews";

interface BrandShellProps {
  brand: string;
  activeTab: BrandNavTab;
  pendingCount: number;
  mcpUrl: string;
  sidebarExtra?: ReactNode;
  children: ReactNode;
}

/**
 * Plain, Qontext-style Brand shell: white, light grey and black, so the Brand's
 * own colours remain the only colour on screen.
 */
export function BrandShell({ brand, activeTab, pendingCount, mcpUrl, sidebarExtra, children }: BrandShellProps) {
  const navItems: { id: BrandNavTab; label: string; href: string; badge?: number }[] = [
    { id: "context", label: "Context", href: `/brands/${brand}` },
    { id: "reviews", label: "Change reviews", href: `/brands/${brand}/reviews`, badge: pendingCount },
  ];

  return (
    <div className="flex min-h-screen bg-white text-neutral-900">
      <aside className="flex w-72 shrink-0 flex-col border-r border-neutral-100 p-4">
        <Link href="/" className="text-sm text-neutral-400 hover:text-neutral-900">
          ← Brands
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">{brand}</h1>

        <nav aria-label="Brand sections" className="mt-5 space-y-1">
          {navItems.map((item) => {
            const active = item.id === activeTab;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors ${
                  active ? "bg-neutral-900 text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                }`}
              >
                <span>{item.label}</span>
                {typeof item.badge === "number" && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                      active ? "bg-white text-neutral-900" : "bg-neutral-900 text-white"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {sidebarExtra && <div className="mt-6 flex-1 overflow-y-auto">{sidebarExtra}</div>}

        <div className="mt-auto pt-6">
          <div className="rounded-lg bg-neutral-50 p-3 text-xs">
            <div className="font-medium text-neutral-500">MCP URL</div>
            <code className="mt-1 block break-all text-neutral-700">{mcpUrl}</code>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">{children}</main>
    </div>
  );
}
