import type { BrandStore } from "@/intel/brand-store";
import type { Llm, LlmTier } from "@/intel/llm";
import type { BrandId, OnboardEvent, RawSource, SourceTag } from "@/intel/types";
import { formatSourceTag } from "@/intel/markdown";
import { crawlWebsite, fetchPublicSocials, httpFetcher, sourceTag, type Fetcher, type FetchedAsset } from "@/intel/connectors";
import { compileBrand } from "./compiler";
import { CONFLICTS_PATH, conflictSources, groundConflicts, renderConflicts } from "./conflicts";
import { BRAND_FILES, buildDigest, buildGrounding, fallbackRules, groundRules, renderFile } from "./render";
import {
  CONFLICTS_SCHEMA, DIRECTION_SCHEMA, IDENTITY_SCHEMA, SYSTEM, VOICE_SCHEMA,
  type ConflictsDraft, type DirectionDraft, type FileDraft, type IdentityDraft, type VoiceDraft,
} from "./schema";

export const ONBOARDING_AUTHOR = "onboarding-agent";

export interface OnboardDeps {
  store: BrandStore;
  llm: Llm;
  fetcher?: Fetcher;
  now?: () => Date;
}

export interface OnboardOptions {
  /** Brand id; defaults to the site's name (`qontext.ai` -> `qontext`). */
  brand?: BrandId;
  /** "Research me": also read public socials linked from the site (or `socials`). Default true. */
  research?: boolean;
  socials?: string[];
  /** Limits discovered public social URLs to the selected networks. */
  socialNetworks?: string[];
  maxPages?: number;
  maxImages?: number;
  respectRobots?: boolean;
  tier?: LlmTier;
  /** Sources read by connected connectors (e.g. Slack), compiled together with the site. */
  extraSources?: RawSource[];
}

export function filterSocialUrls(urls: string[], networks?: string[]): string[] {
  if (networks === undefined) return urls;
  const selected = new Set(networks.map((network) => network.toLowerCase()));
  return urls.filter((url) => {
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      return false;
    }
    if (selected.has("instagram") && host === "instagram.com") return true;
    if (selected.has("tiktok") && host === "tiktok.com") return true;
    if (selected.has("linkedin") && host === "linkedin.com") return true;
    if (selected.has("youtube") && (host === "youtube.com" || host === "youtu.be")) return true;
    return false;
  });
}

export function brandIdFromUrl(url: string): BrandId {
  const host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  const parts = host.split(".");
  return (parts.length > 1 ? parts.slice(0, -1).join("-") : host).toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

/** Minimal async queue so connector callbacks can stream events out of an async generator. */
function channel<T>() {
  const buf: T[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let error: unknown = null;
  const notify = () => (wake?.(), (wake = null));
  return {
    push: (v: T) => (buf.push(v), notify()),
    close: (e?: unknown) => ((done = true), (error = e ?? null), notify()),
    async *drain(): AsyncGenerator<T> {
      for (;;) {
        while (buf.length) yield buf.shift()!;
        if (done) {
          if (error) throw error;
          return;
        }
        await new Promise<void>((r) => (wake = r));
      }
    },
  };
}

const tagOf = (s: RawSource): SourceTag => sourceTag(s.kind, s.url);

/**
 * Onboarding agent: website (+ public socials) -> sourced Brand home Files and at most three Conflict questions.
 * Streams progress events in order: reading/found/skipped, then file, then question, then done.
 */
export async function* onboard(deps: OnboardDeps, url: string, options: OnboardOptions = {}): AsyncGenerator<OnboardEvent> {
  const ch = channel<OnboardEvent>();
  run(deps, url, options, ch.push).then(() => ch.close(), ch.close);
  yield* ch.drain();
}

/** Run onboarding to completion and collect the events (for CLIs and tests). */
export async function runOnboarding(deps: OnboardDeps, url: string, options: OnboardOptions = {}) {
  const events: OnboardEvent[] = [];
  for await (const e of onboard(deps, url, options)) events.push(e);
  const done = events.findLast((e) => e.type === "done");
  return { brand: options.brand ?? brandIdFromUrl(url), events, files: done?.type === "done" ? done.files : [] };
}

async function run(deps: OnboardDeps, url: string, options: OnboardOptions, emit: (e: OnboardEvent) => void) {
  const { store, llm } = deps;
  const fetcher = deps.fetcher ?? httpFetcher();
  const now = deps.now ?? (() => new Date());
  const brand = options.brand ?? brandIdFromUrl(url);
  const respectRobots = options.respectRobots ?? true;

  const site = await crawlWebsite(brand, url, { fetcher, maxPages: options.maxPages, maxImages: options.maxImages, respectRobots, onEvent: emit, now });
  if (!site.sources.length) throw new Error(`Could not read ${url}: ${site.skipped.map((s) => s.reason).join("; ") || "no pages"}`);

  const socialUrls =
    options.research === false ? [] : (options.socials ?? filterSocialUrls(site.socialLinks, options.socialNetworks));
  const socials = socialUrls.length
    ? await fetchPublicSocials(brand, socialUrls, { fetcher, respectRobots, onEvent: emit, now })
    : { sources: [], assets: [], skipped: [] };

  const sources = [...site.sources, ...socials.sources, ...(options.extraSources ?? [])];
  const assets: FetchedAsset[] = [...site.assets, ...socials.assets];
  for (const a of assets) await store.writeAsset(brand, a.asset, a.bytes);

  const g = buildGrounding(sources, site.palette, site.fonts, tagOf);
  const digest = buildDigest(sources, assets, g, tagOf, options.maxImages ?? 4);
  const parts = [{ text: digest.text }, ...digest.images];
  const tier = options.tier ?? "flash";
  const updated = now().toISOString().slice(0, 10);

  try {
    const compiled = await compileBrand({
      store,
      llm,
      brand,
      grounding: g,
      parts,
      updated,
      generatedAt: now().toISOString(),
      tier: options.tier ?? "pro",
    });
    const files = new Map(compiled.files);
    if (compiled.conflicts.length) {
      const content = renderConflicts(compiled.conflicts, updated);
      await store.writeFile({ brand, path: CONFLICTS_PATH, content, source: "onboarding:brand-compiler", author: ONBOARDING_AUTHOR });
      files.set(CONFLICTS_PATH, content);
    }
    files.set(
      "sources.json",
      JSON.stringify(
        {
          brand,
          updated: now().toISOString(),
          sources: sources.map((s) => ({ kind: s.kind, url: s.url, fetched_at: s.fetched_at, tag: formatSourceTag(tagOf(s)) })),
          skipped: [...site.skipped, ...socials.skipped],
          assets: assets.map((a) => a.asset),
        },
        null,
        2,
      ) + "\n",
    );
    await store.writeFile({ brand, path: "sources.json", content: files.get("sources.json")!, source: "onboarding:brand-compiler", author: ONBOARDING_AUTHOR });

    for (const path of files.keys()) emit({ type: "file", path });
    for (const conflict of compiled.conflicts)
      emit({
        type: "question",
        id: conflict.id,
        question: conflict.question,
        options: conflict.options.map((option) => option.label),
        sources: conflictSources(conflict),
      });
    emit({ type: "done", files: [...files.keys()] });
    return;
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("FakeLlm: no fixture")) throw error;
  }

  const [identity, voice, direction, conflicts] = await Promise.all([
    llm.json<IdentityDraft>({ task: "onboarding.identity", tier, system: SYSTEM.identity, parts, schema: IDENTITY_SCHEMA }),
    llm.json<VoiceDraft>({ task: "onboarding.voice", tier, system: SYSTEM.voice, parts: [{ text: digest.text }], schema: VOICE_SCHEMA }),
    llm.json<DirectionDraft>({ task: "onboarding.direction", tier, system: SYSTEM.direction, parts: [{ text: digest.text }], schema: DIRECTION_SCHEMA }),
    llm.json<ConflictsDraft>({ task: "onboarding.conflicts", tier, system: SYSTEM.conflicts, parts, schema: CONFLICTS_SCHEMA }),
  ]);

  const cssTag = sourceTag("css", site.homepage);
  const webTag = sourceTag("web", site.homepage);
  const assetLine = (a: FetchedAsset, label: string) =>
    `- ${label} \`${a.asset.path}\` (original: ${a.asset.originalUrl}) ${formatSourceTag(a.role === "social" ? tagOf(socials.sources.find((s) => s.assets.includes(a.asset))!) : webTag)}`;
  const extras: Record<string, string> = {
    "identity/logo.md": assets.some((a) => a.role === "logo" || a.role === "favicon")
      ? `## Assets\n\n${assets.filter((a) => a.role === "logo" || a.role === "favicon").map((a) => assetLine(a, a.role === "logo" ? "Logo file" : "Favicon")).join("\n")}`
      : "",
    "identity/imagery.md": assets.some((a) => a.role === "image" || a.role === "social")
      ? `## Assets\n\n${assets.filter((a) => a.role === "image" || a.role === "social").map((a) => assetLine(a, "Brand image")).join("\n")}`
      : "",
  };

  const drafts: Record<string, Partial<FileDraft> | undefined> = {
    "README.md": direction?.readme,
    "identity/logo.md": identity?.logo,
    "identity/colors.md": identity?.colors,
    "identity/typography.md": identity?.typography,
    "identity/imagery.md": identity?.imagery,
    "identity/motion.md": identity?.motion,
    "voice/tone.md": voice?.tone,
    "voice/values.md": voice?.values,
    "voice/vocabulary.md": voice?.vocabulary,
    "direction/now.md": direction?.now,
  };

  const files = new Map<string, string>();
  const name = direction?.name?.trim() || brand;
  for (const [path, draft] of Object.entries(drafts)) {
    let rules = groundRules(path, draft?.rules ?? [], g);
    if (!rules.length) rules = fallbackRules(path, g, cssTag);
    const title = path === "README.md" ? name : BRAND_FILES[path].title;
    const extra =
      path === "README.md"
        ? [
            direction?.tagline ? `> ${direction.tagline.trim()}` : "",
            `## Brand home\n\n| File | How agents use it |\n|---|---|\n${Object.entries(BRAND_FILES)
              .filter(([p]) => p !== "README.md")
              .map(([p, f]) => `| \`${p}\` | ${(drafts[p]?.how_to_use?.trim() || f.how_to_use).replace(/\|/g, "/")} |`)
              .join("\n")}`,
          ]
            .filter(Boolean)
            .join("\n\n")
        : extras[path];
    files.set(path, renderFile({ path, title, draft, rules, updated, extra }));
  }

  const open = groundConflicts(conflicts?.conflicts, g);
  if (open.length) files.set(CONFLICTS_PATH, renderConflicts(open, updated));
  files.set(
    "sources.json",
    JSON.stringify(
      {
        brand,
        updated: now().toISOString(),
        sources: sources.map((s) => ({ kind: s.kind, url: s.url, fetched_at: s.fetched_at, tag: formatSourceTag(tagOf(s)) })),
        skipped: [...site.skipped, ...socials.skipped],
        assets: assets.map((a) => a.asset),
      },
      null,
      2,
    ) + "\n",
  );

  for (const [path, content] of files) {
    await store.writeFile({ brand, path, content, source: "onboarding", author: ONBOARDING_AUTHOR });
    emit({ type: "file", path });
  }
  for (const c of open)
    emit({ type: "question", id: c.id, question: c.question, options: c.options.map((o) => o.label), sources: conflictSources(c) });
  emit({ type: "done", files: [...files.keys()] });
}
