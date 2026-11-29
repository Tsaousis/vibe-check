import { NextResponse } from "next/server";
import { z } from "zod";
import { SOURCE_KINDS } from "@/domain";
import { getBrandService } from "@/brand-service";
import { assertBrandId, getBrandStore } from "@/brand-store";
import { readJson } from "@/lib/local-only";
import { requirePermission } from "@/lib/access-control";

export const runtime = "nodejs";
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

const Choice = z.enum(["accept", "reject", "yes", "no"]);

/** Change reviews send `{ action }`, Studio sends `{ decision }`; `edits` only apply on accept. */
const DecisionBody = z.object({
  action: Choice.optional(),
  decision: Choice.optional(),
  decidedBy: z.string().max(120).optional(),
  reason: z.string().max(400).optional(),
  edits: z
    .object({
      summary: z.string().optional(),
      rules: z.array(RuleSchema).optional(),
      changes: z.array(FileChangeSchema).optional(),
    })
    .optional(),
});

function errorStatus(message: string): number {
  if (/not found/i.test(message)) return 404;
  if (/already/i.test(message)) return 409;
  if (/^Invalid (edit|path)/.test(message) || /has no path/.test(message)) return 400;
  return 500;
}

function validBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ brand: string; id: string }> }) {
  const { brand, id } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  try {
    const proposal = await getBrandStore().getProposal(brand, id);
    if (!proposal) return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    return NextResponse.json({ proposal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load Proposal";
    return NextResponse.json({ error: message }, { status: errorStatus(message) });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string; id: string }> }) {
  const access = requirePermission(req, "brand:approve");
  if (access.response) return access.response;
  const { brand, id } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });

  const body = DecisionBody.safeParse(await readJson(req));
  if (!body.success) return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });
  const choice = body.data.action ?? body.data.decision;
  if (!choice) return NextResponse.json({ error: 'Provide action: "accept" | "reject"' }, { status: 400 });

  try {
    const service = getBrandService();
    const decidedBy = access.principal.name;
    if (choice === "accept" || choice === "yes") {
      const result = await service.accept(brand, id, { decidedBy, edits: body.data.edits });
      return NextResponse.json({ status: "accepted", ...result });
    }

    const proposal = await service.reject(brand, id, { decidedBy, reason: body.data.reason });
    return NextResponse.json({ status: "rejected", proposal });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to decide Proposal";
    return NextResponse.json({ error: message }, { status: errorStatus(message) });
  }
}
