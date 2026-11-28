import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getBrandStore } from "@/brand-store";
import { BrandShell } from "@/components/brand-shell";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
  children: ReactNode;
};

export default async function BrandLayout({ params, children }: Props) {
  const { brand } = await params;
  const store = getBrandStore();
  const brands = await store.listBrands();
  if (!brands.includes(brand)) notFound();
  const pending = await store.listProposals(brand, { status: "pending" });

  return (
    <BrandShell brand={brand} brands={brands} pendingCount={pending.length}>
      {children}
    </BrandShell>
  );
}
