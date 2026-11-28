import { onboardingSummary } from "@/brand-service/onboard-summary";
import { brandDisplayName, isValidBrandSlug } from "@/lib/onboarding-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/onboard/summary?brand=<slug>
 * Returns real category counts, palette swatches, fonts, tagline and logo Asset from the Brand home.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const brand = searchParams.get("brand")?.trim();
  if (!brand) {
    return Response.json({ error: "Query parameter 'brand' is required." }, { status: 400 });
  }
  if (!isValidBrandSlug(brand)) {
    return Response.json({ error: `Invalid brand id: ${brand}` }, { status: 400 });
  }

  try {
    return Response.json(await onboardingSummary(brand));
  } catch (err) {
    return Response.json({ brand, brandName: brandDisplayName(brand), error: (err as Error).message }, { status: 500 });
  }
}
