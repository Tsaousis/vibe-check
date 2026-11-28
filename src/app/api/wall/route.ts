import { NextResponse } from "next/server";
import { getBrandStore } from "@/brand-store";
import { generateWallOutputs, loadWallData, SHARED_WALL_BRIEF } from "@/lib/wall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/wall — returns the Multi-brand wall payload for all Brands (telli, Arbio, Qontext, + extra). */
export async function GET() {
  const payload = await loadWallData(getBrandStore());
  return NextResponse.json(payload);
}

/** POST /api/wall — generates & persists exemplary/wall-tiktok.md and logs passing brand_police Verdicts. */
export async function POST(req: Request) {
  let body: { brands?: string[]; brief?: string } = {};
  try {
    body = (await req.json()) as { brands?: string[]; brief?: string };
  } catch {
    body = {};
  }

  const result = await generateWallOutputs(getBrandStore(), {
    brands: Array.isArray(body.brands) ? body.brands : undefined,
    brief: typeof body.brief === "string" && body.brief.trim() ? body.brief.trim() : SHARED_WALL_BRIEF,
    client: "wall-api",
  });

  return NextResponse.json(result);
}
