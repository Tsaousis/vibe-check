import { getBrandStore, type BrandStore } from "@/brand-store";
import { assertBrandId } from "@/brand-store/paths";
import type { BrandId } from "@/domain";
import {
  assetPublicUrl,
  brandDisplayName,
  extractColorsFromMarkdown,
  extractFontsFromMarkdown,
  extractOneLinerFromMarkdown,
  summarizeFiles,
  toneSummaryFromMarkdown,
} from "@/lib/onboarding-helpers";

/** Reads one File's content (null when missing or the store is unreachable). */
export async function readOnboardedFileContent(
  brand: BrandId,
  path: string,
  store: BrandStore = getBrandStore(),
): Promise<string | null> {
  try {
    return (await store.readFile(brand, path))?.content ?? null;
  } catch {
    return null;
  }
}

/** Category counts, palette, fonts, tagline, tone and logo Asset of a freshly onboarded Brand home. */
export async function onboardingSummary(brand: BrandId, store: BrandStore = getBrandStore()) {
  assertBrandId(brand);
  const [files, assets, readme, colors, typography, tone] = await Promise.all([
    store.listFiles(brand),
    store.listAssets(brand).catch(() => []),
    store.readFile(brand, "README.md").catch(() => null),
    store.readFile(brand, "identity/colors.md").catch(() => null),
    store.readFile(brand, "identity/typography.md").catch(() => null),
    store.readFile(brand, "voice/tone.md").catch(() => null),
  ]);

  const paths = files.map((f) => f.path);
  const headingMatch = readme?.content.match(/^#\s+(.+)$/m);
  const logoAsset = assets.find(
    (a) =>
      /logo|wordmark|mark/i.test(a.path) &&
      (a.contentType ? a.contentType.startsWith("image/") : /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(a.path)),
  );

  return {
    brand,
    brandName: headingMatch?.[1]?.trim() || brandDisplayName(brand),
    tagline: readme ? (extractOneLinerFromMarkdown(readme.content) ?? "") : "",
    toneSummary: tone ? toneSummaryFromMarkdown(tone.content) : "",
    summary: summarizeFiles(paths),
    swatches: colors ? extractColorsFromMarkdown(colors.content) : [],
    fonts: typography ? extractFontsFromMarkdown(typography.content) : [],
    logoUrl: logoAsset ? assetPublicUrl(brand, logoAsset.path) : undefined,
    files: paths,
  };
}
