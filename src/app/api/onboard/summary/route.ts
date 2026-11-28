import { getBrandStore } from "@/brand-store";
import {
  assetPublicUrl,
  brandDisplayName,
  extractColorsFromMarkdown,
  extractFontsFromMarkdown,
  extractOneLinerFromMarkdown,
  summarizeFiles,
} from "@/lib/onboarding-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/onboard/summary?brand=<slug>
 * Returns real category counts, palette swatches, fonts, tagline and logo Asset from the Brand home.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const brand = searchParams.get("brand")?.trim();
  if (!brand) {
    return Response.json({ error: "Query parameter 'brand' is required." }, { status: 400 });
  }

  const store = getBrandStore();
  try {
    const [files, assets, readme, colors, typography, tone] = await Promise.all([
      store.listFiles(brand),
      store.listAssets(brand).catch(() => []),
      store.readFile(brand, "README.md").catch(() => null),
      store.readFile(brand, "identity/colors.md").catch(() => null),
      store.readFile(brand, "identity/typography.md").catch(() => null),
      store.readFile(brand, "voice/tone.md").catch(() => null),
    ]);

    const paths = files.map((f) => f.path);
    const summary = summarizeFiles(paths);
    const swatches = colors ? extractColorsFromMarkdown(colors.content) : [];
    const fonts = typography ? extractFontsFromMarkdown(typography.content) : [];
    const tagline = readme ? extractOneLinerFromMarkdown(readme.content) ?? "" : "";
    const headingMatch = readme?.content.match(/^#\s+(.+)$/m);
    const brandName = headingMatch?.[1]?.trim() || brandDisplayName(brand);
    const toneSummary =
      tone?.content
        .split("\n")
        .find((l) => /^\s*-\s+/.test(l))
        ?.replace(/^\s*-\s+/, "")
        .replace(/\[src:[^\]]+\]/g, "")
        .trim() ?? "";

    const logoAsset = assets.find((a) => /logo|wordmark|mark/i.test(a.path));
    const logoUrl = logoAsset ? assetPublicUrl(brand, logoAsset.path) : undefined;

    return Response.json({
      brand,
      brandName,
      tagline,
      toneSummary,
      summary,
      swatches,
      fonts,
      logoUrl,
      files: paths,
    });
  } catch (err) {
    return Response.json(
      {
        brand,
        brandName: brandDisplayName(brand),
        error: (err as Error).message,
      },
      { status: 500 },
    );
  }
}
