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
  const brands = await getBrandStore().listBrands();
  if (!brands.includes(brand)) notFound();

  return (
    <BrandShell brand={brand} brands={brands}>
      {children}
    </BrandShell>
  );
}
