import { z } from "zod";
import { getBrandService } from "@/brand-service";
import { readJson } from "@/lib/local-only";
import { requirePermission } from "@/lib/access-control";

export const runtime = "nodejs";

const FrameSchema = z.object({
  index: z.number().int().positive(),
  timestamp: z.string().max(16).optional(),
  cardText: z.string().max(200).optional(),
  caption: z.string().max(400).optional(),
  visual: z.string().max(400),
});

const SingleLine = (max: number) => z.string().min(1).max(max).regex(/^[^\r\n]+$/, "must be one line");

const FeedbackBodySchema = z.object({
  action: z.enum(["keep", "never"]),
  pieceId: z.string().min(1).max(120).regex(/^[a-z0-9][a-z0-9._-]*$/i, "letters, digits, . _ - only"),
  pieceTitle: SingleLine(200),
  channel: z.enum(["tiktok", "linkedin", "instagram", "text", "image", "video"]),
  format: z.enum(["video", "image", "text"]).optional(),
  versionLabel: z.string().min(1).max(32).regex(/^[a-z0-9][a-z0-9 ._-]*$/i, "letters, digits, space . _ - only"),
  note: z.string().max(400).optional(),
  summaryContext: z.string().max(4000).optional(),
  frames: z.array(FrameSchema).max(40).optional(),
  postCopy: z.string().max(4000).optional(),
  author: SingleLine(120).optional(),
});

/** Creates a sourced pending Proposal from Studio "Keep this" / "Never this". */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ brand: string }> },
) {
  const access = requirePermission(req, "brand:write");
  if (access.response) return access.response;
  try {
    const { brand } = await params;
    const raw = await readJson(req);
    if (raw === undefined) return Response.json({ error: "Malformed JSON body" }, { status: 400 });
    const parsed = FeedbackBodySchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid Studio feedback payload", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const proposal = await getBrandService().studioFeedback(brand, {
      ...parsed.data,
      author: access.principal.name,
    });
    return Response.json({ proposal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Studio Proposal";
    const status = /invalid brand/i.test(message) ? 400 : /not found/i.test(message) ? 404 : 500;
    return Response.json({ error: message }, { status });
  }
}
