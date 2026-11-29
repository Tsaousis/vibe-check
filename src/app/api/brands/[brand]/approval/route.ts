import { NextResponse } from "next/server";
import { z } from "zod";
import { approvalState, ApprovalError, getBrandService } from "@/brand-service";
import { assertBrandId, getBrandStore } from "@/brand-store";
import { readJson } from "@/lib/local-only";
import { requirePermission } from "@/lib/access-control";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ApproveBody = z.object({ approvedBy: z.string().max(120).optional() });

function validBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}

/** GET /api/brands/:brand/approval: the Brand graph, open Conflicts and the latest approval. */
export async function GET(_req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const { brand } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  try {
    return NextResponse.json(await approvalState(getBrandStore(), brand));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Failed to load approval" }, { status: 500 });
  }
}

/** POST /api/brands/:brand/approval: approves the Brand (409 while Conflicts are open) and regenerates Skills. */
export async function POST(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const access = requirePermission(req, "brand:approve");
  if (access.response) return access.response;
  const { brand } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  const raw = (await readJson(req)) ?? {};
  const body = ApproveBody.safeParse(raw);
  if (!body.success) return NextResponse.json({ error: "Invalid approval payload" }, { status: 400 });
  try {
    const result = await getBrandService().approve(brand, { approvedBy: access.principal.name });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ApprovalError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: (err as Error).message || "Failed to approve Brand" }, { status: 500 });
  }
}
