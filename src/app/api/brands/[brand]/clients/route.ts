import { getClientsDashboard } from "@/brand-service";
import { getBrandStore } from "@/brand-store";
import { appBaseUrl } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ brand: string }> };

/** Returns live Retrieval log, Connected Client agents and weekly off-brand stats for a Brand. */
export async function GET(_req: Request, { params }: Ctx) {
  const { brand } = await params;
  const store = getBrandStore();
  const brands = await store.listBrands();
  if (!brands.includes(brand)) {
    return Response.json({ error: `Unknown Brand: ${brand}` }, { status: 404 });
  }

  const { brandName, dashboard } = await getClientsDashboard(store, brand);

  return Response.json({
    brand,
    brandName,
    brands,
    mcpUrl: `${appBaseUrl()}/api/mcp/${brand}`,
    generatedAt: new Date().toISOString(),
    dashboard,
  });
}
