import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
};

const SAFE_TYPES = new Set(Object.values(TYPES));

/** Only image/font/video/PDF types are served as-is; anything else (e.g. text/html) is a download. */
function assetContentType(recorded: string | undefined, rel: string): string {
  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
  const candidate = (recorded ?? TYPES[ext] ?? "").split(";")[0].trim().toLowerCase();
  return SAFE_TYPES.has(candidate) ? candidate : "application/octet-stream";
}

const ASSET_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
} as const;

/** Serves an Asset: GET /api/brands/<brand>/assets/<path under assets/>. */
export async function GET(_req: Request, { params }: { params: Promise<{ brand: string; path: string[] }> }) {
  const { brand, path } = await params;
  const rel = ["assets", ...path].join("/");
  const asset = await getBrandStore().readAsset(brand, rel).catch(() => null);
  if (!asset) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(asset.data), {
    headers: { "content-type": assetContentType(asset.meta.contentType, rel), ...ASSET_HEADERS },
  });
}
