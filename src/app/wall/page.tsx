import type { Metadata } from "next";
import { getBrandStore } from "@/brand-store";
import { MultiBrandWall } from "@/components/multi-brand-wall";
import { loadWallData } from "@/lib/wall";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Multi-brand wall — Vibe Check",
  description: "Same brief, same agent, visibly different Brands — powered by each Brand home.",
};

export default async function WallPage() {
  const data = await loadWallData(getBrandStore());
  return <MultiBrandWall initialData={data} />;
}
