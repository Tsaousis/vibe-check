import { z } from "zod";
import { getBrandService } from "@/brand-service";
import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";

const DecisionBodySchema = z.object({
  decision: z.enum(["accept", "reject", "yes", "no"]).optional(),
  action: z.enum(["accept", "reject", "yes", "no"]).optional(),
  decidedBy: z.string().max(120).optional(),
  reason: z.string().max(400).optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ brand: string; id: string }> },
) {
  const { brand, id } = await params;
  const proposal = await getBrandStore().getProposal(brand, id);
  if (!proposal) return Response.json({ error: "Proposal not found" }, { status: 404 });
  return Response.json({ proposal });
}

/** Applies a Change review decision (Yes / No) to a pending Proposal via brand-service. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ brand: string; id: string }> },
) {
  try {
    const { brand, id } = await params;
    const raw = await req.json();
    const parsed = DecisionBodySchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json({ error: "Invalid Change review payload" }, { status: 400 });
    }

    const choice = parsed.data.decision ?? parsed.data.action;
    if (!choice) {
      return Response.json({ error: 'Provide decision: "accept" | "reject"' }, { status: 400 });
    }

    const service = getBrandService();
    if (choice === "accept" || choice === "yes") {
      const result = await service.accept(brand, id, {
        decidedBy: parsed.data.decidedBy ?? "Head of Brand",
      });
      return Response.json({
        status: "accepted",
        proposal: result.proposal,
        written: result.written.map((v) => ({ path: v.path, version: v.version })),
        regeneratedSkills: result.regeneratedSkills,
      });
    }

    const proposal = await service.reject(brand, id, {
      decidedBy: parsed.data.decidedBy ?? "Head of Brand",
      reason: parsed.data.reason,
    });
    return Response.json({ status: "rejected", proposal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to apply Change review";
    const status = message.includes("not found") ? 404 : message.includes("already") ? 409 : 500;
    return Response.json({ error: message }, { status });
  }
}
