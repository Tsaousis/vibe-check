import { notFound } from "next/navigation";
import { getBrandStore } from "@/brand-store";
import { BrandHeader } from "@/components/brand-header";
import { ClientsDashboard } from "@/components/clients-dashboard";
import { appBaseUrl } from "@/lib/env";
import { buildClientsDashboardData, formatBrandDisplayName } from "@/lib/retrieval-stats";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
  searchParams: Promise<{ connect?: string }>;
};

export default async function BrandClientsPage({ params, searchParams }: Props) {
  const { brand } = await params;
  const { connect } = await searchParams;

  const store = getBrandStore();
  const brands = await store.listBrands();
  if (!brands.includes(brand)) notFound();

  const [events, readme] = await Promise.all([
    store.listEvents(brand, { limit: 500 }),
    store.readFile(brand, "README.md"),
  ]);

  const brandName = formatBrandDisplayName(brand, readme?.content);
  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;
  const initialData = buildClientsDashboardData(events);
  const generatedAt = new Date().toISOString();

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <BrandHeader brand={brand} brandName={brandName} brands={brands} activeTab="clients" />
      <main>
        <ClientsDashboard
          brand={brand}
          brandName={brandName}
          mcpUrl={mcpUrl}
          initialData={initialData}
          initialGeneratedAt={generatedAt}
          initialOpenConsent={connect === "claude"}
        />
      </main>
    </div>
  );
}
