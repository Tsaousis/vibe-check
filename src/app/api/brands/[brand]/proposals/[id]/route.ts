import { NextResponse } from "next/server";
import { z } from "zod";
import { SOURCE_KINDS } from "@/domain";
import { getBrandService } from "@/brand-service";
import { assertBrandId } from "@/brand-store";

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

function errorStatus(message: string): number {
  if (/not found/i.test(message)) return 404;
  if (/already/i.test(message)) return 409;
  if (/^Invalid (edit|path)/.test(message) || /has no path/.test(message)) return 400;
  return 500;
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string; id: string }> }) {
  const { brand, id } = await ctx.params;
  try {
    assertBrandId(brand);
  } catch {
    return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  }
  const body = DecisionBody.safeParse(await req.json().catch(() => undefined));
  if (!body.success) return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });

  try {
    const service = getBrandService();
    if (body.data.action === "accept") {
      const result = await service.accept(brand, id, {
        decidedBy: body.data.decidedBy ?? "Head of Brand",
        edits: body.data.edits,
      });
      return NextResponse.json(result);
    }

    const proposal = await service.reject(brand, id, {
      decidedBy: body.data.decidedBy ?? "Head of Brand",
      reason: body.data.reason,
    });
    return NextResponse.json({ proposal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to decide Proposal";
    return NextResponse.json({ error: message }, { status: errorStatus(message) });
  }
}
