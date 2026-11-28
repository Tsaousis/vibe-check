import * as cheerio from "cheerio";
import type { Asset, BrandId, RawSource } from "@/intel/types";
import { formatSourceTag } from "@/intel/markdown";
import { decodeText, robotsPolicy, type Fetcher } from "./fetcher";
import { extractColors, extractFonts, extractMotion, googleFontFamilies, type FontUse, type MotionUse, type Swatch } from "./css";
import { isSocialProfile } from "./socials";
import {
  absUrl, extOf, hostPath, isOk, mapLimit, mimeOf, sourceTag, toAsset,
  type EventSink, type FetchedAsset, type Skipped,
} from "./util";

export interface WebsiteOptions {
  fetcher: Fetcher;
  /** Homepage plus key pages. */
  maxPages?: number;
  maxImages?: number;
  maxStylesheets?: number;
  respectRobots?: boolean;
  onEvent?: EventSink;
  now?: () => Date;
}

export interface WebsiteCrawl {
  brand: BrandId;
  homepage: string;
  /** One `web` RawSource per page read, plus one `css` RawSource with palette, fonts and motion in `meta`. */
  sources: RawSource[];
  assets: FetchedAsset[];
  palette: Swatch[];
  fonts: FontUse[];
  motion: MotionUse;
  logo: Asset | null;
  socialLinks: string[];
  skipped: Skipped[];
}

const KEY_PAGES = [
  "about", "company", "mission", "manifesto", "story", "team", "brand", "press", "product", "features", "platform",
  "pricing", "customers", "case-studies", "solutions", "use-cases", "careers", "jobs", "blog", "news",
];
const SKIP_PAGES = /legal|privacy|imprint|impressum|terms|cookie|login|signin|sign-in|signup|sign-up|register|cart|checkout|\.(pdf|zip|png|jpe?g|svg|webp|xml|json)$/i;
const TEXT_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,button,th,td";
const MAX_PAGE_TEXT = 6000;

interface ParsedPage {
  url: string;
  title: string;
  description: string;
  text: string;
  headings: string[];
  links: string[];
  stylesheets: string[];
  inlineCss: string;
  googleFonts: string[];
  logoCandidates: ({ kind: "url"; url: string } | { kind: "svg"; svg: string })[];
  favicons: string[];
  images: string[];
}

const sameSite = (a: string, b: string) =>
  new URL(a).hostname.replace(/^www\./, "") === new URL(b).hostname.replace(/^www\./, "");

function parsePage(html: string, url: string): ParsedPage {
  const $ = cheerio.load(html);
  const meta = (sel: string) => $(sel).attr("content")?.trim() ?? "";
  const stylesheets = $('link[rel~="stylesheet"]').map((_, el) => absUrl($(el).attr("href"), url)).get().filter(Boolean) as string[];
  const inlineCss = [
    ...$("style").map((_, el) => $(el).text()).get(),
    ...$("[style]").map((_, el) => `x{${$(el).attr("style")}}`).get(),
  ].join("\n");
  const googleFonts = stylesheets.flatMap(googleFontFamilies);

  const logoCandidates: ParsedPage["logoCandidates"] = [];
  const homeHref = (h?: string) => !!h && ["/", "./", url, new URL(url).origin, `${new URL(url).origin}/`].includes(h);
  $("img").each((_, el) => {
    const e = $(el);
    const hint = `${e.attr("alt") ?? ""} ${e.attr("class") ?? ""} ${e.attr("src") ?? ""} ${e.attr("id") ?? ""}`;
    const inHomeLink = homeHref(e.closest("a").attr("href"));
    if (/logo/i.test(hint) || (inHomeLink && e.closest("header,nav").length)) {
      const src = absUrl(e.attr("src"), url);
      if (src) logoCandidates.push({ kind: "url", url: src });
    }
  });
  $("svg").each((_, el) => {
    const e = $(el);
    const hint = `${e.attr("class") ?? ""} ${e.attr("aria-label") ?? ""} ${e.find("title").text()}`;
    const link = e.closest("a");
    if (/logo/i.test(hint) || (homeHref(link.attr("href")) && (link.closest("header,nav").length || /logo|home/i.test(link.attr("aria-label") ?? "")))) {
      if (!e.find("use").length) logoCandidates.push({ kind: "svg", svg: $.html(el) });
    }
  });
  const logoish = (el: Parameters<typeof $>[0]) => {
    const e = $(el);
    return /logo/i.test(`${e.attr("class") ?? ""} ${e.attr("aria-label") ?? ""} ${e.attr("data-framer-name") ?? ""} ${e.attr("id") ?? ""}`);
  };
  $("a, header, nav, div")
    .filter((_, el) => logoish(el) || (el.tagName === "a" && homeHref($(el).attr("href")) && $(el).closest("header,nav").length > 0))
    .find("[style*='data:image/svg+xml']")
    .each((_, el) => {
      const m = ($(el).attr("style") ?? "").match(/url\((['"]?)data:image\/svg\+xml(?:;charset=[\w-]+)?,(.*?)\1\)/);
      if (m) logoCandidates.push({ kind: "svg", svg: decodeURIComponent(m[2]) });
    });
  const sameAs: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      JSON.stringify(JSON.parse($(el).text()), (k, v) => {
        if (k === "sameAs") sameAs.push(...[v].flat().filter((x): x is string => typeof x === "string"));
        return v;
      });
    } catch {
      // ignore invalid JSON-LD
    }
  });
  const favicons = [
    ...$('link[rel~="icon"]').map((_, el) => absUrl($(el).attr("href"), url)).get(),
    ...$('link[rel="apple-touch-icon"]').map((_, el) => absUrl($(el).attr("href"), url)).get(),
  ].filter(Boolean) as string[];
  const images = [
    absUrl(meta('meta[property="og:image"]'), url),
    absUrl(meta('meta[name="twitter:image"]'), url),
    ...$("main img, section img, img")
      .filter((_, el) => !/logo|icon|avatar/i.test(`${$(el).attr("alt") ?? ""} ${$(el).attr("src") ?? ""}`))
      .map((_, el) => absUrl($(el).attr("src"), url))
      .get(),
  ].filter((u): u is string => !!u && !/\.svg(\?|$)/i.test(u));
  const links = [...$("a[href]").map((_, el) => absUrl($(el).attr("href"), url)).get(), ...sameAs.map((h) => absUrl(h, url))].filter(
    Boolean,
  ) as string[];

  $("script,style,noscript,svg,template,iframe").remove();
  const seen = new Set<string>();
  const lines: string[] = [];
  const headings: string[] = [];
  $(TEXT_SELECTOR).each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (!t || t.length < 2 || seen.has(t)) return;
    seen.add(t);
    const h = /^h([1-6])$/i.exec(el.tagName);
    if (h) headings.push(t);
    lines.push(h ? `${"#".repeat(Number(h[1]))} ${t}` : t);
  });
  const title = $("title").first().text().trim() || meta('meta[property="og:title"]');
  const description = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  const text = [title && `Title: ${title}`, description && `Description: ${description}`, ...lines]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_PAGE_TEXT);
  return {
    url, title, description, text, headings, links: [...new Set(links)], stylesheets: [...new Set(stylesheets)], inlineCss,
    googleFonts, logoCandidates, favicons: [...new Set(favicons)], images: [...new Set(images)],
  };
}

function pickKeyPages(home: ParsedPage, max: number): string[] {
  const scored = home.links
    .filter((l) => sameSite(l, home.url) && !SKIP_PAGES.test(new URL(l).pathname))
    .map((l) => {
      const u = new URL(l);
      u.search = "";
      return u.toString().replace(/\/$/, "");
    })
    .filter((l, i, a) => a.indexOf(l) === i && hostPath(l) !== hostPath(home.url))
    .map((l) => {
      const segs = new URL(l).pathname.split("/").filter(Boolean);
      const k = KEY_PAGES.findIndex((p) => segs[0]?.toLowerCase().startsWith(p));
      return { l, score: (k === -1 ? 100 : k) + (segs.length - 1) * 50 };
    })
    .sort((a, b) => a.score - b.score);
  return scored.slice(0, max).map((s) => s.l);
}

/** Website connector: homepage plus a few key pages to `RawSource`s, CSS facts and Assets. Never interprets taste. */
export async function crawlWebsite(brand: BrandId, inputUrl: string, opts: WebsiteOptions): Promise<WebsiteCrawl> {
  const { fetcher, maxPages = 6, maxImages = 4, maxStylesheets = 6, respectRobots = true, onEvent = () => {} } = opts;
  const now = opts.now ?? (() => new Date());
  const homepage = new URL(/^https?:\/\//i.test(inputUrl) ? inputUrl : `https://${inputUrl}`).toString();
  const allowed = respectRobots ? robotsPolicy(fetcher) : async () => true;
  const skipped: Skipped[] = [];
  const skip = (url: string, reason: string) => {
    skipped.push({ url, reason });
    onEvent({ type: "skipped", url, reason });
  };
  const empty: WebsiteCrawl = {
    brand, homepage, sources: [], assets: [], palette: [], fonts: [], motion: { durations: [], easings: [] }, logo: null,
    socialLinks: [], skipped,
  };

  const readPage = async (url: string): Promise<{ page: ParsedPage; fetchedAt: string } | null> => {
    if (!(await allowed(url))) return skip(url, "robots.txt disallows this page"), null;
    onEvent({ type: "reading", url, kind: "web" });
    const res = await fetcher(url);
    if (!isOk(res)) return skip(url, `HTTP ${res.status || res.contentType}`), null;
    if (!/html/i.test(res.contentType)) return skip(url, `not HTML (${res.contentType})`), null;
    return { page: parsePage(decodeText(res.body), res.finalUrl || url), fetchedAt: now().toISOString() };
  };

  const home = await readPage(homepage);
  if (!home) return empty;
  const others = (await mapLimit(pickKeyPages(home.page, maxPages - 1), 4, readPage)).filter(
    (p): p is NonNullable<typeof p> => !!p,
  );
  const pages = [home, ...others];

  const sheetUrls = [...new Set(pages.flatMap((p) => p.page.stylesheets))]
    .filter((s) => !s.includes("fonts.googleapis.com"))
    .slice(0, maxStylesheets);
  const sheets = await mapLimit(sheetUrls, 4, async (url) => {
    onEvent({ type: "reading", url, kind: "css" });
    const res = await fetcher(url);
    if (!isOk(res)) return skip(url, `HTTP ${res.status || res.contentType}`), "";
    return decodeText(res.body);
  });
  const css = [...pages.map((p) => p.page.inlineCss), ...sheets].join("\n");
  const palette = extractColors(css);
  const fonts = extractFonts(css, pages.flatMap((p) => p.page.googleFonts));
  const motion = extractMotion(css);
  const cssTag = sourceTag("css", homepage);
  for (const s of palette.slice(0, 8)) onEvent({ type: "found", what: "swatch", value: s.hex, source: cssTag });
  for (const f of fonts.slice(0, 4)) onEvent({ type: "found", what: "font", value: f.family, source: cssTag });

  const assets: FetchedAsset[] = [];
  const webTag = sourceTag("web", homepage);
  const fetchImage = async (url: string) => {
    const res = await fetcher(url);
    const mime = mimeOf(res);
    return isOk(res) && mime.startsWith("image/") ? { res, mime } : null;
  };

  let logo: Asset | null = null;
  for (const c of home.page.logoCandidates) {
    if (c.kind === "svg") {
      const bytes = new TextEncoder().encode(c.svg);
      logo = toAsset("assets/logo.svg", "image/svg+xml", bytes, homepage, now().toISOString());
      assets.push({ asset: logo, bytes, role: "logo" });
      break;
    }
    const img = await fetchImage(c.url);
    if (img) {
      logo = toAsset(`assets/logo.${extOf(img.mime)}`, img.mime, img.res.body, c.url, now().toISOString());
      assets.push({ asset: logo, bytes: img.res.body, role: "logo" });
      break;
    }
  }
  for (const [i, url] of home.page.favicons.slice(0, 2).entries()) {
    const img = await fetchImage(url);
    if (!img) continue;
    const a = toAsset(`assets/favicon${i ? `-${i + 1}` : ""}.${extOf(img.mime)}`, img.mime, img.res.body, url, now().toISOString());
    assets.push({ asset: a, bytes: img.res.body, role: "favicon" });
    if (!logo) logo = a;
  }
  if (logo) onEvent({ type: "found", what: "logo", value: logo.path, source: webTag });

  const imageUrls = [...new Set(pages.flatMap((p) => p.page.images))];
  let n = 0;
  for (const url of imageUrls) {
    if (n >= maxImages) break;
    const img = await fetchImage(url);
    if (!img) continue;
    n++;
    const a = toAsset(`assets/images/${n}.${extOf(img.mime)}`, img.mime, img.res.body, url, now().toISOString());
    assets.push({ asset: a, bytes: img.res.body, role: "image" });
    onEvent({ type: "found", what: "image", value: a.path, source: webTag });
  }

  const sources: RawSource[] = pages.map(({ page, fetchedAt }, i) => ({
    brand,
    kind: "web",
    url: page.url,
    fetched_at: fetchedAt,
    text: page.text,
    meta: { title: page.title, description: page.description, headings: page.headings },
    assets: i === 0 ? assets.map((a) => a.asset) : [],
  }));
  sources.push({
    brand,
    kind: "css",
    url: homepage,
    fetched_at: home.fetchedAt,
    text: [
      `Colours (most used first, * = design token): ${palette.slice(0, 16).map((s) => `${s.hex}${s.token ? "*" : ""} x${s.count}`).join(", ")}`,
      `Font families: ${fonts.slice(0, 8).map((f) => `${f.family} x${f.count}`).join(", ")}`,
      `Transition durations: ${motion.durations.map((d) => `${d.value} x${d.count}`).join(", ") || "none"}`,
      `Easings: ${motion.easings.map((d) => `${d.value} x${d.count}`).join(", ") || "none"}`,
      `Source tag: ${formatSourceTag(cssTag)}`,
    ].join("\n"),
    meta: { palette, fonts, motion },
    assets: [],
  });

  const socialLinks = [...new Set(pages.flatMap((p) => p.page.links).filter(isSocialProfile))];
  return { brand, homepage, sources, assets, palette, fonts, motion, logo, socialLinks, skipped };
}
