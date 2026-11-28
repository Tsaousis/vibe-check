import { createHash } from "node:crypto";
import type { Asset, OnboardEvent, SourceTag } from "@/intel/types";
import type { FetchResult } from "./fetcher";

/** An Asset plus its bytes, ready for `BrandStore.writeAsset`. */
export interface FetchedAsset {
  asset: Asset;
  bytes: Uint8Array;
  role: "logo" | "favicon" | "image" | "social";
}

export interface Skipped {
  url: string;
  reason: string;
}

export type EventSink = (e: OnboardEvent) => void;

/** `https://www.qontext.ai/about/` -> `qontext.ai/about` (the `detail` of a `[src: ...]` tag). */
export function hostPath(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.hostname.replace(/^www\./, "")}${path}`;
}

export const sourceTag = (kind: SourceTag["kind"], url: string): SourceTag => ({ kind, detail: hostPath(url) });

const EXT_BY_MIME: Record<string, string> = {
  "image/svg+xml": "svg",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

export function mimeOf(res: Pick<FetchResult, "contentType" | "url">): string {
  const ct = res.contentType.split(";")[0].trim().toLowerCase();
  if (ct.startsWith("image/")) return ct;
  const ext = new URL(res.url).pathname.split(".").pop()?.toLowerCase() ?? "";
  const byExt = Object.entries(EXT_BY_MIME).find(([, e]) => e === ext);
  return byExt?.[0] ?? ct;
}

export const extOf = (mime: string) => EXT_BY_MIME[mime] ?? "bin";

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function toAsset(path: string, mime: string, bytes: Uint8Array, originalUrl: string, fetchedAt: string): Asset {
  return { path, mime, originalUrl, fetchedAt, sha256: sha256(bytes) };
}

export const isOk = (r: FetchResult) => r.status >= 200 && r.status < 300 && r.body.byteLength > 0;

export function absUrl(href: string | undefined, base: string): string | null {
  if (!href || href.startsWith("data:") || href.startsWith("javascript:") || href.startsWith("mailto:")) return null;
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
