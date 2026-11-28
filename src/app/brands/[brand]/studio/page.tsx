import { notFound } from "next/navigation";
import { getBrandStore } from "@/brand-store";
import { brandName } from "@/brand-service/propose";
import { StudioWorkspace } from "@/components/studio/studio-workspace";
import { buildDemoStudioPieces, extractBrandColors, groupStudioPieces } from "@/lib/studio";
import type { BrandFile } from "@/domain";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
};

export default async function StudioPage({ params }: Props) {
  const { brand } = await params;
  const store = getBrandStore();
  const [brands, entries, events, pendingProposals, assets] = await Promise.all([
    store.listBrands(),
    store.listFiles(brand),
    store.listEvents(brand, { limit: 200 }),
    store.listProposals(brand, { status: "pending" }),
    store.listAssets(brand),
  ]);

  if (entries.length === 0) notFound();

  const fullFiles = (await Promise.all(entries.map((e) => store.readFile(brand, e.path)))).filter(
    (f): f is BrandFile => f !== null,
  );

  const realPieces = groupStudioPieces(brand, events, fullFiles);
  const hasPersistedEvents = realPieces.length > 0;
  const pieces = hasPersistedEvents ? realPieces : buildDemoStudioPieces(brand, fullFiles);

  const logoAsset =
    assets.find((a) => /logo/i.test(a.path) && /\.svg$/i.test(a.path)) ??
    assets.find((a) => /logo/i.test(a.path));
  const logoUrl = logoAsset
    ? `/api/brands/${encodeURIComponent(brand)}/assets/${logoAsset.path.replace(/^assets\//, "")}`
    : brand === "arbio"
      ? `/api/brands/${encodeURIComponent(brand)}/assets/logo/arbio-wordmark.svg`
      : undefined;

  return (
    <StudioWorkspace
      brand={brand}
      brandDisplayName={brandName(brand, fullFiles)}
      brands={brands.includes(brand) ? brands : [brand, ...brands]}
      pieces={pieces}
      hasPersistedEvents={hasPersistedEvents}
      pendingProposals={pendingProposals.length}
      logoUrl={logoUrl}
      brandColors={extractBrandColors(fullFiles)}
    />
  );
}
