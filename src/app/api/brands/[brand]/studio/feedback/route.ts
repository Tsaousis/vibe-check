import { z } from "zod";
import { getBrandService } from "@/brand-service";

export const runtime = "nodejs";

const FrameSchema = z.object({
  index: z.number().int().positive(),
  timestamp: z.string().optional(),
  cardText: z.string().optional(),
  caption: z.string().optional(),
  visual: z.string(),
});

const FeedbackBodySchema = z.object({
  action: z.enum(["keep", "never"]),
  pieceId: z.string().min(1),
  pieceTitle: z.string().min(1),
  channel: z.string().min(1),
  format: z.enum(["video", "image", "text"]).optional(),
  versionLabel: z.string().min(1),
  note: z.string().max(400).optional(),
  summaryContext: z.string().max(4000).optional(),
  frames: z.array(FrameSchema).optional(),
  postCopy: z.string().max(4000).optional(),
  author: z.string().max(120).optional(),
});

/** Creates a sourced pending Proposal from Studio "Keep this" / "Never this". */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ brand: string }> },
) {
  try {
    const { brand } = await params;
    const raw = await req.json();
    const parsed = FeedbackBodySchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid Studio feedback payload", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const proposal = await getBrandService().studioFeedback(brand, parsed.data);
    return Response.json({ proposal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Studio Proposal";
    return Response.json({ error: message }, { status: 500 });
  }
}
