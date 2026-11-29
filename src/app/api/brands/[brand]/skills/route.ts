import { NextResponse } from "next/server";
import { z } from "zod";
import { getBrandService } from "@/brand-service";
import { assertBrandId } from "@/brand-store";
import { requirePermission } from "@/lib/access-control";

export const dynamic = "force-dynamic";

const Body = z.object({
  workflow: z.string().min(1),
  content: z.string().min(1).optional(),
  url: z.string().url().optional(),
  name: z.string().optional(),
  description: z.string().optional(),
  author: z.string().optional(),
});

function validBrand(brand: string): boolean {
  try {
    assertBrandId(brand);
    return true;
  } catch {
    return false;
  }
}

export async function GET(_: Request, ctx: { params: Promise<{ brand: string }> }) {
  const { brand } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  return NextResponse.json({ skills: await getBrandService().listSkills(brand) });
}

export async function POST(req: Request, ctx: { params: Promise<{ brand: string }> }) {
  const access = requirePermission(req, "skills:write");
  if (access.response) return access.response;
  const { brand } = await ctx.params;
  if (!validBrand(brand)) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success || Boolean(body.data.content) === Boolean(body.data.url)) {
    return NextResponse.json({ error: "Provide a workflow and exactly one of content or url." }, { status: 400 });
  }
  try {
    return NextResponse.json(
      await getBrandService().saveSkill(brand, { ...body.data, author: access.principal.name }),
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Skill could not be saved." },
      { status: 400 },
    );
  }
}
