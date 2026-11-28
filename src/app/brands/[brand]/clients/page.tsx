import { notFound } from "next/navigation";
import { getClientsDashboard } from "@/brand-service";
import { getBrandStore } from "@/brand-store";
import { ClientsDashboard } from "@/components/clients-dashboard";
import { appBaseUrl } from "@/lib/env";
import { tools } from "@/mcp/tools";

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

  const { brandName, dashboard } = await getClientsDashboard(store, brand);
  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;
  const generatedAt = new Date().toISOString();

  return (
    <main className="min-w-0 flex-1 bg-white text-neutral-900">
      <ClientsDashboard
        brand={brand}
        brandName={brandName}
        mcpUrl={mcpUrl}
        mcpTools={tools.map((t) => t.name)}
        initialData={dashboard}
        initialGeneratedAt={generatedAt}
        initialOpenConsent={connect === "claude"}
      />
    </main>
  );
}
