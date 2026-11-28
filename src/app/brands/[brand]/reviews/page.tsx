import { notFound } from "next/navigation";
import { assertBrandId, getBrandStore } from "@/brand-store";
import { BrandShell } from "@/components/brand-shell";
import { ChangeReviews, type ReviewItem } from "@/components/change-reviews";
import { appBaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
};

export default async function ChangeReviewsPage({ params }: Props) {
  const { brand } = await params;
  if (!isValidBrand(brand)) notFound();
  const store = getBrandStore();
  const files = await store.listFiles(brand);
  if (files.length === 0) notFound();

  const proposals = await store.listProposals(brand);
  const pendingCount = proposals.filter((p) => p.status === "pending").length;

  const items: ReviewItem[] = await Promise.all(
    proposals.map(async (proposal) => {
      const entries = await Promise.all(
        proposal.changes.map(async (change) => {
          // A change without baseVersion creates the File, so it is always diffed against an empty File.
          const baseFile = change.baseVersion !== undefined ? await store.readFile(brand, change.path, change.baseVersion) : null;
          return [change.path, baseFile?.content ?? ""] as const;
        }),
      );
      return { proposal, baseContents: Object.fromEntries(entries) };
    }),
  );

  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;

  return (
    <BrandShell brand={brand} activeTab="reviews" pendingCount={pendingCount} mcpUrl={mcpUrl}>
      <ChangeReviews brand={brand} initialItems={items} />
    </BrandShell>
  );
}

function isValidBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}
