import { createHash } from "node:crypto";
import * as cheerio from "cheerio";
import type { BrandId, RawSource, SourceKind } from "@/intel/types";
import { decodeText, robotsPolicy, type Fetcher } from "./fetcher";
import { extOf, hostPath, isOk, mapLimit, mimeOf, sourceTag, toAsset, type EventSink, type FetchedAsset, type Skipped } from "./util";

export type SocialPlatform = Extract<SourceKind, "instagram" | "linkedin" | "tiktok">;

export interface SocialPost {
  caption: string;
  hashtags: string[];
}

export interface SocialsOptions {
  fetcher: Fetcher;
  respectRobots?: boolean;
  onEvent?: EventSink;
  now?: () => Date;
}

export interface SocialsResult {
  sources: RawSource[];
  assets: FetchedAsset[];
  skipped: Skipped[];
}

const PROFILE_PATTERNS: [SocialPlatform, RegExp][] = [
  ["instagram", /^https?:\/\/(www\.)?instagram\.com\/(?!p\/|reel\/|explore\/|accounts\/)[\w.]+\/?$/i],
  ["linkedin", /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/(company|showcase)\/[\w-]+\/?$/i],
  ["tiktok", /^https?:\/\/(www\.)?tiktok\.com\/@[\w.]+\/?$/i],
];

export function socialPlatform(url: string): SocialPlatform | null {
  const clean = url.split(/[?#]/)[0];
  return PROFILE_PATTERNS.find(([, re]) => re.test(clean))?.[0] ?? null;
}

export const isSocialProfile = (url: string) => socialPlatform(url) !== null;

const LOGIN_WALL = /\/(accounts\/login|login|signin|authwall|uas\/login|checkpoint|challenge)/i;

function walkJson(v: unknown, visit: (o: Record<string, unknown>) => void, depth = 0) {
  if (depth > 12 || v === null || typeof v !== "object") return;
  if (Array.isArray(v)) return v.forEach((x) => walkJson(x, visit, depth + 1));
  visit(v as Record<string, unknown>);
  for (const x of Object.values(v)) walkJson(x, visit, depth + 1);
}

const hashtagsOf = (t: string) => [...t.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
const EMOJI_RE = /\p{Extended_Pictographic}/u;

/** Mechanical post patterns (counts only; the onboarding agent interprets them). */
export function postPatterns(posts: SocialPost[]) {
  const tags = new Map<string, number>();
  posts.flatMap((p) => p.hashtags).forEach((t) => tags.set(t, (tags.get(t) ?? 0) + 1));
  const n = posts.length || 1;
  return {
    posts: posts.length,
    avgCaptionLength: Math.round(posts.reduce((s, p) => s + p.caption.length, 0) / n),
    withEmoji: posts.filter((p) => EMOJI_RE.test(p.caption)).length,
    withHashtags: posts.filter((p) => p.hashtags.length).length,
    allCapsWords: posts.reduce((s, p) => s + (p.caption.match(/\b[A-Z]{3,}\b/g)?.length ?? 0), 0),
    topHashtags: [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tag, count]) => ({ tag, count })),
  };
}

function parseProfile(html: string) {
  const $ = cheerio.load(html);
  const meta = (sel: string) => $(sel).attr("content")?.trim() ?? "";
  const posts: SocialPost[] = [];
  const bios: string[] = [];
  const jsonBlobs = $('script[type="application/ld+json"], script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE')
    .map((_, el) => $(el).text())
    .get();
  for (const blob of jsonBlobs) {
    try {
      walkJson(JSON.parse(blob), (o) => {
        if (typeof o.signature === "string" && o.signature) bios.push(o.signature);
        if (typeof o.description === "string" && o["@type"] && /Organization|Person|ProfilePage/.test(String(o["@type"])))
          bios.push(o.description);
        const caption = typeof o.desc === "string" ? o.desc : typeof o.articleBody === "string" ? o.articleBody : null;
        if (caption) posts.push({ caption, hashtags: hashtagsOf(caption) });
      });
    } catch {
      // not JSON we understand; skip
    }
  }
  return {
    title: meta('meta[property="og:title"]') || $("title").first().text().trim(),
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    image: meta('meta[property="og:image"]'),
    bios: [...new Set(bios)],
    posts: posts.slice(0, 30),
  };
}

/**
 * Public socials connector (Instagram, LinkedIn, TikTok profiles). Public pages only, no login:
 * robots.txt blocks, login walls and errors are logged as `skipped`, never bypassed.
 */
export async function fetchPublicSocials(brand: BrandId, urls: string[], opts: SocialsOptions): Promise<SocialsResult> {
  const { fetcher, respectRobots = true, onEvent = () => {} } = opts;
  const now = opts.now ?? (() => new Date());
  const allowed = respectRobots ? robotsPolicy(fetcher) : async () => true;
  const skipped: Skipped[] = [];
  const assets: FetchedAsset[] = [];
  const skip = (url: string, reason: string) => {
    skipped.push({ url, reason });
    onEvent({ type: "skipped", url, reason });
    return null;
  };

  const one = async (url: string): Promise<RawSource | null> => {
    const platform = socialPlatform(url);
    if (!platform) return skip(url, "not a supported public profile URL");
    if (!(await allowed(url))) return skip(url, `${platform} robots.txt disallows automated access`);
    onEvent({ type: "reading", url, kind: platform });
    const res = await fetcher(url);
    if (LOGIN_WALL.test(new URL(res.finalUrl || url).pathname)) return skip(url, `${platform} requires login`);
    if (!isOk(res)) return skip(url, `HTTP ${res.status || res.contentType}`);
    const p = parseProfile(decodeText(res.body));
    if (!p.description && !p.posts.length && !p.bios.length) return skip(url, `${platform} returned no public profile data`);
    const fetchedAt = now().toISOString();
    const srcAssets = [];
    if (p.image) {
      const img = await fetcher(p.image);
      const mime = mimeOf(img);
      if (isOk(img) && mime.startsWith("image/")) {
        const a = toAsset(`assets/social/${platform}-profile-${createHash("sha256").update(url).digest("hex").slice(0, 8)}.${extOf(mime)}`, mime, img.body, p.image, fetchedAt);
        assets.push({ asset: a, bytes: img.body, role: "social" });
        srcAssets.push(a);
        onEvent({ type: "found", what: "image", value: a.path, source: sourceTag(platform, url) });
      }
    }
    const patterns = postPatterns(p.posts);
    return {
      brand,
      kind: platform,
      url,
      fetched_at: fetchedAt,
      text: [
        `Profile: ${p.title}`,
        p.description && `Description: ${p.description}`,
        ...p.bios.map((b) => `Bio: ${b}`),
        ...p.posts.map((post, i) => `Post ${i + 1}: ${post.caption}`),
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 6000),
      meta: { platform, handle: hostPath(url).split("/").pop(), patterns },
      assets: srcAssets,
    };
  };

  const sources = (await mapLimit([...new Set(urls)], 3, one)).filter((s): s is RawSource => !!s);
  return { sources, assets, skipped };
}
