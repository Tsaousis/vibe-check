import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";

/** Content types an Asset may be served as, by extension; anything else downloads as octet-stream. */
const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  woff2: "font/woff2",
  ttf: "font/ttf",
  mp4: "video/mp4",
};

/**
 * Assets come from scraped sites and uploads, so they are served as inert files: the content type
 * follows the extension allowlist (never the stored meta), and a sandbox CSP keeps an opened SVG
 * from running scripts on the app origin.
 */
const SECURITY_HEADERS = {
  "content-security-policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};

/** Serves an Asset: GET /api/brands/<brand>/assets/<path under assets/>. */
export async function GET(_req: Request, { params }: { params: Promise<{ brand: string; path: string[] }> }) {
  const { brand, path } = await params;
  const rel = ["assets", ...path].join("/");
  const asset = await getBrandStore().readAsset(brand, rel).catch(() => null);
  if (!asset) return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
  const type = TYPES[ext];
  return new Response(new Uint8Array(asset.data), {
    headers: {
      ...SECURITY_HEADERS,
      "content-type": type ?? "application/octet-stream",
      ...(type ? {} : { "content-disposition": "attachment" }),
    },
  });
}
