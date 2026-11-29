import { getBrandService, NotImplementedError } from "@/brand-service";
import { answerConflictFallback, ConflictAnswerError } from "@/brand-service/onboard-fallback";
import { isValidBrandSlug } from "@/lib/onboarding-helpers";
import { requirePermission } from "@/lib/access-control";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * POST /api/onboard/conflict
 * Resolves an onboarding Conflict question and writes the settled Rule to the Brand home.
 * Affected Files are derived server-side from the Conflict; any client-sent paths are ignored.
 */
export async function POST(req: Request) {
  const access = requirePermission(req, "brand:approve");
  if (access.response) return access.response;
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const brand = optionalString(body.brand)?.trim();
  const questionId = optionalString(body.questionId)?.trim();
  if (!brand || !questionId) {
    return Response.json({ error: "Both brand and questionId are required." }, { status: 400 });
  }
  if (!isValidBrandSlug(brand)) {
    return Response.json({ error: `Invalid brand id: ${brand}` }, { status: 400 });
  }
  const answer = {
    questionId,
    optionId: optionalString(body.optionId),
    text: optionalString(body.text),
  };

  try {
    let written;
    try {
      written = await getBrandService().answerConflict(brand, answer);
    } catch (err) {
      if (!(err instanceof NotImplementedError)) throw err;
      written = await answerConflictFallback(brand, { ...answer, answerLabel: optionalString(body.answerLabel) });
    }
    return Response.json({ ok: true, written: written.map((v) => ({ path: v.path, version: v.version })) });
  } catch (err) {
    if (err instanceof ConflictAnswerError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    return Response.json({ error: (err as Error).message || "Failed to save conflict decision" }, { status: 500 });
  }
}
