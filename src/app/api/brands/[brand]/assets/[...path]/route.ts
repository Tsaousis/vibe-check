import { getBrandStore } from "@/brand-store";

export const runtime = "nodejs";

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

/** Serves an Asset: GET /api/brands/<brand>/assets/<path under assets/>. */
export async function GET(_req: Request, { params }: { params: Promise<{ brand: string; path: string[] }> }) {
  const { brand, path } = await params;
  const rel = ["assets", ...path].join("/");
  const asset = await getBrandStore().readAsset(brand, rel).catch(() => null);
  if (!asset) return new Response("Not found", { status: 404 });
  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
  const contentType = asset.meta.contentType ?? TYPES[ext] ?? "application/octet-stream";
  const headers: Record<string, string> = {
    "content-type": contentType,
    "x-content-type-options": "nosniff",
  };
  if (contentType.includes("svg")) {
    headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  }
  return new Response(new Uint8Array(asset.data), { headers });
}
