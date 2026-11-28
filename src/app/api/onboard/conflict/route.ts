import { getBrandService, NotImplementedError } from "@/brand-service";
import { answerConflictFallback } from "@/brand-service/onboard-fallback";
import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ConflictRequestBody {
  brand: string;
  questionId: string;
  optionId?: string;
  text?: string;
  affectedPaths?: string[];
  answerLabel?: string;
  question?: string;
}

/**
 * POST /api/onboard/conflict
 * Resolves an onboarding Conflict question and writes the settled Rule to the Brand home.
 */
export async function POST(req: Request) {
  let body: ConflictRequestBody;
  try {
    body = (await req.json()) as ConflictRequestBody;
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const brand = body.brand?.trim();
  const questionId = body.questionId?.trim();
  if (!brand || !questionId) {
    return Response.json({ error: "Both brand and questionId are required." }, { status: 400 });
  }

  const service = getBrandService();
  try {
    const written = await service.answerConflict(brand, {
      questionId,
      optionId: body.optionId,
      text: body.text,
    });
    return Response.json({
      ok: true,
      written: written.map((v) => ({ path: v.path, version: v.version })),
    });
  } catch (err) {
    if (err instanceof NotImplementedError) {
      const written = await answerConflictFallback(getBrandStore(), brand, {
        questionId,
        optionId: body.optionId,
        text: body.text,
        affectedPaths: body.affectedPaths,
        answerLabel: body.answerLabel,
        question: body.question,
      });
      return Response.json({
        ok: true,
        written: written.map((v) => ({ path: v.path, version: v.version })),
      });
    }
    return Response.json({ error: (err as Error).message || "Failed to save conflict decision" }, { status: 500 });
  }
}
