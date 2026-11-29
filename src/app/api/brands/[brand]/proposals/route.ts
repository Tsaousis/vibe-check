import { NextResponse } from "next/server";
import { z } from "zod";
import { SOURCE_KINDS, type ProposalStatus } from "@/domain";
import { getBrandService } from "@/brand-service";
import { assertBrandId, getBrandStore } from "@/brand-store";
import { requirePermission } from "@/lib/access-control";

export const dynamic = "force-dynamic";

const ProposeBody = z.object({
  trigger: z.enum(["slack", "source_sync", "studio", "reference", "client_agent", "onboarding", "human"]).default("human"),
  text: z.string().min(1),
  source: z.object({
    kind: z.enum(SOURCE_KINDS),
    detail: z.string().min(1),
  }),
  context: z.record(z.string(), z.unknown()).optional(),
  author: z.string().optional(),
});

const StatusParam = z.enum(["pending", "accepted", "rejected"] satisfies ProposalStatus[]).nullable();

function isValidBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const { brand } = await ctx.params;
  if (!isValidBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  const status = StatusParam.safeParse(new URL(req.url).searchParams.get("status"));
  if (!status.success) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const all = await getBrandStore().listProposals(brand);
  const proposals = status.data ? all.filter((p) => p.status === status.data) : all;
  const counts = {
    pending: all.filter((p) => p.status === "pending").length,
    accepted: all.filter((p) => p.status === "accepted").length,
    rejected: all.filter((p) => p.status === "rejected").length,
  };
  return NextResponse.json({ proposals, counts });
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const access = requirePermission(req, "brand:write");
  if (access.response) return access.response;
  const { brand } = await ctx.params;
  if (!isValidBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  const body = ProposeBody.safeParse(await req.json().catch(() => undefined));
  if (!body.success) return NextResponse.json({ error: "Invalid Proposal payload" }, { status: 400 });
  try {
    const proposal = await getBrandService().propose(brand, body.data.trigger, {
      text: body.data.text,
      source: body.data.source,
      context: body.data.context,
      author: access.principal.name,
    });
    if (!proposal) {
      return NextResponse.json({ proposal: null, message: "No Brand Rule found in this text; no Proposal created." });
    }
    return NextResponse.json({ proposal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Proposal";
    return NextResponse.json({ error: message }, { status: /has no Files/.test(message) ? 404 : 500 });
  }
}
