import { NextResponse } from "next/server";
import { z } from "zod";
import { SOURCE_KINDS } from "@/domain";
import { getBrandService } from "@/brand-service";

export const dynamic = "force-dynamic";

const RuleSchema = z.object({
  text: z.string(),
  sources: z.array(z.object({ kind: z.enum(SOURCE_KINDS), detail: z.string() })),
  path: z.string().optional(),
  line: z.number().optional(),
});

const FileChangeSchema = z.object({
  path: z.string(),
  content: z.string(),
  baseVersion: z.number().optional(),
});

const DecisionBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    decidedBy: z.string().optional(),
    edits: z
      .object({
        summary: z.string().optional(),
        rules: z.array(RuleSchema).optional(),
        changes: z.array(FileChangeSchema).optional(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal("reject"),
    decidedBy: z.string().optional(),
    reason: z.string().optional(),
  }),
]);

export async function POST(req: Request, ctx: { params: Promise<{ brand: string; id: string }> }) {
  try {
    const { brand, id } = await ctx.params;
    const body = DecisionBody.parse(await req.json());
    const service = getBrandService();

    if (body.action === "accept") {
      const result = await service.accept(brand, id, {
        decidedBy: body.decidedBy ?? "Head of Brand",
        edits: body.edits,
      });
      return NextResponse.json(result);
    }

    const proposal = await service.reject(brand, id, {
      decidedBy: body.decidedBy ?? "Head of Brand",
      reason: body.reason,
    });
    return NextResponse.json({ proposal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to decide Proposal";
    const status = /not found/i.test(message) ? 404 : /already/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
