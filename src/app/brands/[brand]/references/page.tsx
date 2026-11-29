import { redirect } from "next/navigation";

interface Props {
  params: Promise<{ brand: string }>;
}

export default async function ReferencesPage({ params }: Props) {
  const { brand } = await params;
  redirect(`/brands/${encodeURIComponent(brand)}`);
}
