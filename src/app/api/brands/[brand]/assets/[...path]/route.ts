import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";

/** Content types the Asset endpoint serves, derived only from the file extension. */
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

/** Assets come from external Sources (brand books, Figma, websites): never let them run as documents on the app origin. */
const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
};

/** Serves an Asset: GET /api/brands/<brand>/assets/<path under assets/>. */
export async function GET(_req: Request, { params }: { params: Promise<{ brand: string; path: string[] }> }) {
  const { brand, path } = await params;
  const rel = ["assets", ...path].join("/");
  const asset = await getBrandStore().readAsset(brand, rel).catch(() => null);
  if (!asset) return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
  return new Response(new Uint8Array(asset.data), {
    headers: { ...SECURITY_HEADERS, "content-type": TYPES[ext] ?? "application/octet-stream" },
  });
}
