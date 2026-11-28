import type { RawAsset, RawSource } from "@/domain";
import { extractImages, extractUrls, htmlTitle, htmlToText } from "./html";
import { getHttp, type HttpGet } from "./http";
import type { Connector } from "./types";

const ASSET_EXT = /\.(svg|png|jpe?g|webp|gif|pdf|zip|woff2?|ttf|otf)$/i;
const SKIP_PATH = /^\/(_build|_next|api|static|assets\/js)\b|\.(js|css|json|xml|ico|txt|webmanifest)$/i;
const ASSET_CT: Record<string, string> = {
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf", zip: "application/zip", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf",
};

/** Page id used in `[src: brandbook:<page>]` tags, e.g. "brand.telli.com/colors". */
export function brandbookPageId(url: string): string {
  const u = new URL(url);
  return (u.host + u.pathname).replace(/\/$/, "");
}

/**
 * Brand-book crawler: walks a brand-guidelines site (same host, breadth first) and returns one
 * RawSource per page with its visible text and the brand files it links to (logos, fonts, kits).
 */
export function createBrandbookWebConnector(http: () => HttpGet = getHttp): Connector {
  return {
    id: "brandbook-web",
    kind: "brandbook",
    label: "Brand book (website)",
    available: true,
    async fetch({ brand, target, options }, log) {
      const maxPages = Number(options?.maxPages ?? 15);
      const get = http();
      const start = new URL(target.startsWith("http") ? target : `https://${target}`);
      const queue = [start.toString()];
      const seen = new Set(queue);
      const out: RawSource[] = [];
      while (queue.length && out.length < maxPages) {
        const url = queue.shift()!;
        let res;
        try {
          res = await get(url);
        } catch (e) {
          log?.(`skipped ${url}: ${(e as Error).message}`);
          continue;
        }
        if (res.status >= 400 || !res.contentType.includes("html")) {
          log?.(`skipped ${url} (${res.status})`);
          continue;
        }
        const html = res.body.toString("utf8");
        const text = htmlToText(html);
        const assets = new Map<string, RawAsset>();
        for (const link of extractUrls(html, url)) {
          const u = new URL(link);
          if (u.host !== start.host) continue;
          const ext = u.pathname.match(ASSET_EXT)?.[1]?.toLowerCase();
          if (ext) {
            if (!SKIP_PATH.test(u.pathname)) assets.set(link, { url: link, contentType: ASSET_CT[ext] });
            continue;
          }
          if (SKIP_PATH.test(u.pathname) || u.search) continue;
          const clean = u.origin + u.pathname;
          if (!seen.has(clean)) {
            seen.add(clean);
            queue.push(clean);
          }
        }
        for (const img of extractImages(html, url)) {
          const ext = new URL(img.url).pathname.match(ASSET_EXT)?.[1]?.toLowerCase();
          if (ext && !assets.has(img.url)) assets.set(img.url, { url: img.url, contentType: ASSET_CT[ext], alt: img.alt });
        }
        const title = htmlTitle(html);
        out.push({
          brand,
          kind: "brandbook",
          url,
          fetched_at: new Date().toISOString(),
          text: `${title ? `# ${title}\n` : ""}${text}`,
          assets: [...assets.values()],
        });
        log?.(`read ${brandbookPageId(url)}: ${text.length} chars, ${assets.size} files`);
      }
      return out;
    },
  };
}

export const brandbookWebConnector = createBrandbookWebConnector();
