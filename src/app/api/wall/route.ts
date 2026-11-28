import { NextResponse } from "next/server";
import { getBrandStore } from "@/brand-store";
import { loadWallData } from "@/lib/wall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/wall — read-only Multi-brand wall payload for all Brands (telli, Arbio, Qontext, + extra). */
export async function GET() {
  try {
    const payload = await loadWallData(getBrandStore());
    return NextResponse.json(payload);
  } catch (err) {
    console.error("GET /api/wall failed", err);
    return NextResponse.json({ error: "Could not load the Multi-brand wall" }, { status: 500 });
  }
}
