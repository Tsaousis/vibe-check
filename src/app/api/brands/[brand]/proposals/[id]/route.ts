import { z } from "zod";
import { SOURCE_KINDS } from "@/domain";
import { getBrandService } from "@/brand-service";
import { getBrandStore } from "@/brand-store";
import { forbiddenWrite, isLocalWriteRequest, readJson } from "@/lib/local-only";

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

/** Accepts both `{ action }` (Change reviews) and `{ decision }` (Studio); `edits` only apply on accept. */
const DecisionBodySchema = z.object({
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
  if (/invalid brand/i.test(message)) return 400;
  if (/not found/i.test(message)) return 404;
  if (/already/i.test(message)) return 409;
  return 500;
}

function errorResponse(err: unknown, fallback: string): Response {
  const message = err instanceof Error ? err.message : fallback;
  return Response.json({ error: message }, { status: errorStatus(message) });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ brand: string; id: string }> },
) {
  try {
    const { brand, id } = await params;
    const proposal = await getBrandStore().getProposal(brand, id);
    if (!proposal) return Response.json({ error: "Proposal not found" }, { status: 404 });
    return Response.json({ proposal });
  } catch (err) {
    return errorResponse(err, "Failed to load Proposal");
  }
}

/** Applies a Change review decision (Yes / Edit / No) to a pending Proposal via brand-service. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ brand: string; id: string }> },
) {
  if (!isLocalWriteRequest(req)) return forbiddenWrite();
  try {
    const { brand, id } = await params;
    const raw = await readJson(req);
    if (raw === undefined) return Response.json({ error: "Malformed JSON body" }, { status: 400 });
    const parsed = DecisionBodySchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json({ error: "Invalid Change review payload" }, { status: 400 });
    }

    const choice = parsed.data.action ?? parsed.data.decision;
    if (!choice) {
      return Response.json({ error: 'Provide action: "accept" | "reject"' }, { status: 400 });
    }

    const pending = await getBrandStore().getProposal(brand, id);
    if (!pending) return Response.json({ error: `Proposal ${id} not found` }, { status: 404 });
    if (pending.status !== "pending") {
      return Response.json({ error: `Proposal ${id} is already ${pending.status}` }, { status: 409 });
    }

    const service = getBrandService();
    const decidedBy = parsed.data.decidedBy ?? "Head of Brand";
    if (choice === "accept" || choice === "yes") {
      const result = await service.accept(brand, id, { decidedBy, edits: parsed.data.edits });
      return Response.json({ status: "accepted", ...result });
    }

    const proposal = await service.reject(brand, id, { decidedBy, reason: parsed.data.reason });
    return Response.json({ status: "rejected", proposal });
  } catch (err) {
    return errorResponse(err, "Failed to apply Change review");
  }
}
