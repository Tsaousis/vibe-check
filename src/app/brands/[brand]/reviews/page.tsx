import { getBrandStore } from "@/brand-store";
import { ChangeReviews, type ReviewItem } from "@/components/change-reviews";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
};

/** Change reviews: pending Proposals with Yes / Edit / No, plus the History of past decisions. The layout checks the Brand. */
export default async function ChangeReviewsPage({ params }: Props) {
  const { brand } = await params;
  const store = getBrandStore();
  const proposals = await store.listProposals(brand);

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

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <ChangeReviews brand={brand} initialItems={items} />
    </main>
  );
}
