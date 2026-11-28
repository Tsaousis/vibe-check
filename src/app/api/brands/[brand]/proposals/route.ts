import { NextResponse } from "next/server";
import { z } from "zod";
import { SOURCE_KINDS, type ProposalStatus } from "@/domain";
import { getBrandService } from "@/brand-service";
import { getBrandStore } from "@/brand-store";

export const dynamic = "force-dynamic";

const ProposeBody = z.object({
  trigger: z.enum(["slack", "studio", "reference", "client_agent", "onboarding", "human"]).default("human"),
  text: z.string().min(1),
  source: z.object({
    kind: z.enum(SOURCE_KINDS),
    detail: z.string().min(1),
  }),
  context: z.record(z.string(), z.unknown()).optional(),
  author: z.string().optional(),
});

export async function GET(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const { brand } = await ctx.params;
  const statusParam = new URL(req.url).searchParams.get("status") as ProposalStatus | null;
  const store = getBrandStore();
  const all = await store.listProposals(brand);
  const proposals = statusParam ? all.filter((p) => p.status === statusParam) : all;
  const counts = {
    pending: all.filter((p) => p.status === "pending").length,
    accepted: all.filter((p) => p.status === "accepted").length,
    rejected: all.filter((p) => p.status === "rejected").length,
  };
  return NextResponse.json({ proposals, counts });
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  try {
    const { brand } = await ctx.params;
    const body = ProposeBody.parse(await req.json());
    const service = getBrandService();
    const proposal = await service.propose(brand, body.trigger, {
      text: body.text,
      source: body.source,
      context: body.context,
      author: body.author,
    });
    return NextResponse.json({ proposal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Proposal";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
