import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getBrandService } from "@/brand-service";
import { slackScopeFromTargets } from "@/brand-service/sync-slack";
import { assertBrandId } from "@/brand-store";
import { canvaTargetOptions } from "@/connectors/canva";
import { requirePermission } from "@/lib/access-control";
import { sourceSyncSecret } from "@/lib/env";

export const dynamic = "force-dynamic";

const Kind = z.enum(["slack", "notion", "figma", "canva"]);
const Body = z.object({
  targets: z.array(z.string().min(1)).optional(),
  target: z.string().min(1).optional(),
  query: z.string().optional(),
  folders: z.array(z.string().min(1)).optional(),
  brandTemplates: z.boolean().optional(),
});

function validBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}

function hasSourceSyncSecret(req: Request): boolean {
  const expected = sourceSyncSecret();
  const received = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || expected.length !== received.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export async function GET(req: Request, ctx: { params: Promise<{ brand: string; kind: string }> }) {
  const { brand, kind: rawKind } = await ctx.params;
  const kind = Kind.safeParse(rawKind);
  if (!validBrand(brand) || !kind.success) return NextResponse.json({ error: "Source not found" }, { status: 404 });
  const access = requirePermission(req, "brand:read");
  if (access.response) return access.response;
  const service = getBrandService();
  return NextResponse.json(
    kind.data === "slack"
      ? await service.slackSyncStatus(brand)
      : await service.sourceSyncStatus(brand, kind.data),
  );
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string; kind: string }> }) {
  const { brand, kind: rawKind } = await ctx.params;
  const kind = Kind.safeParse(rawKind);
  if (!validBrand(brand) || !kind.success) return NextResponse.json({ error: "Source not found" }, { status: 404 });
  if (!hasSourceSyncSecret(req)) {
    const access = requirePermission(req, "sources:write");
    if (access.response) return access.response;
  }
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: "Invalid sync payload" }, { status: 400 });

  const service = getBrandService();
  try {
    if (kind.data === "slack") {
      const scope = body.data.targets?.length ? slackScopeFromTargets({ slack: body.data.targets.join(",") }) : undefined;
      return NextResponse.json(await service.syncSlack(brand, { scope, propose: true }));
    }
    const status = await service.sourceSyncStatus(brand, kind.data);
    const saved = (status.cursor?.targets as string[] | undefined) ?? [];
    if (kind.data === "notion") {
      const targets = body.data.targets ?? (body.data.target ? [body.data.target] : saved);
      if (!targets.length) return NextResponse.json({ error: "Notion targets are required for the first sync" }, { status: 400 });
      return NextResponse.json(await service.syncNotion(brand, targets));
    }
    if (kind.data === "figma") {
      const target = body.data.target ?? body.data.targets?.[0] ?? saved[0];
      if (!target) return NextResponse.json({ error: "A Figma file is required for the first sync" }, { status: 400 });
      return NextResponse.json(await service.syncFigma(brand, target));
    }
    const explicit = body.data.targets ?? (body.data.target ? [body.data.target] : undefined);
    const target = explicit?.join(",") ?? (saved[0] === "recent-designs" ? "" : saved.join(","));
    return NextResponse.json(
      await service.syncCanva(brand, {
        ...canvaTargetOptions(body.data.query ?? target),
        folders: body.data.folders,
        brandTemplates: body.data.brandTemplates,
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Source sync failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
