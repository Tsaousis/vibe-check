import type { BrandStore } from "@/intel/brand-store";
import { research, type Tavily } from "@/intel/connectors/tavily";
import type { Llm } from "@/intel/llm";
import { parseFile } from "@/intel/markdown";
import type { BrandId, Proposal, RawSource } from "@/intel/types";
import { proposeReference } from "./propose";
import { isReferenceKind, listReferences, slugify, type Reference } from "./reference";

export const SCOUT_TASKS = { queries: "reference-scout.queries", suggest: "reference-scout.suggest" } as const;

const BRAND_FILES = ["README.md", "voice/", "identity/", "direction/"];
const MAX_QUERIES = 3;
const MAX_BRAND_CHARS = 6000;

export interface ScoutOptions {
  store: BrandStore;
  llm: Llm;
  tavily: Tavily;
  brand: BrandId;
  /** Max suggestions returned. */
  k?: number;
  resultsPerQuery?: number;
  now?: () => Date;
}

export interface ReferenceSuggestion {
  reference: Reference;
  why: string;
  /** Tavily results that back this suggestion; never empty. */
  evidence: { url: string; title: string }[];
  proposal: Proposal;
}

export interface ScoutResult {
  category: string;
  queries: string[];
  suggestions: ReferenceSuggestion[];
  skipped: { query: string; reason: string }[];
}

interface QueriesAnswer {
  category: string;
  queries: string[];
}

interface SuggestAnswer {
  suggestions: {
    name: string;
    kind: string;
    link?: string;
    why: string;
    weight: number;
    scope: string[];
    borrow: string[];
    avoid: string[];
    evidence: number[];
  }[];
}

const QUERIES_SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string" },
    queries: { type: "array", items: { type: "string" } },
  },
  required: ["category", "queries"],
};

const SUGGEST_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          kind: { type: "string", enum: ["brand", "post", "campaign", "book", "film", "philosophy", "typographer"] },
          link: { type: "string" },
          why: { type: "string" },
          weight: { type: "number" },
          scope: { type: "array", items: { type: "string" } },
          borrow: { type: "array", items: { type: "string" } },
          avoid: { type: "array", items: { type: "string" } },
          evidence: { type: "array", items: { type: "integer" } },
        },
        required: ["name", "kind", "why", "weight", "scope", "borrow", "avoid", "evidence"],
      },
    },
  },
  required: ["suggestions"],
};

async function brandSummary(store: BrandStore, brand: BrandId): Promise<string> {
  const paths = (await Promise.all(BRAND_FILES.map((p) => (p.endsWith("/") ? store.listFiles(brand, p) : [p])))).flat();
  const files = await Promise.all(paths.map((p) => store.readFile(brand, p)));
  return files
    .flatMap((f) => (f && !f.deleted ? [`## ${f.path}\n${parseFile(f.content).body.trim()}`] : []))
    .join("\n\n")
    .slice(0, MAX_BRAND_CHARS);
}

const host = (url?: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/**
 * Reference scout: finds top Brands (and other References) in this Brand's category with Tavily and
 * returns grounded suggestions, each as a pending Proposal. Writes nothing to the Brand home.
 */
export async function scoutReferences(opts: ScoutOptions): Promise<ScoutResult> {
  const { store, llm, tavily, brand, k = 5, resultsPerQuery = 5, now = () => new Date() } = opts;
  const summary = await brandSummary(store, brand);
  const existing = await listReferences(store, brand);
  const known = new Set(existing.flatMap((r) => [slugify(r.name), host(r.link)].filter(Boolean)));

  const plan = await llm.json<QueriesAnswer>({
    task: SCOUT_TASKS.queries,
    tier: "flash",
    system:
      "You help a head of brand find References: outside brands, posts, campaigns, books, films, philosophies or typographers worth borrowing from. Name the Brand's category and write web search queries that surface the top Brands in it and adjacent categories with strong taste.",
    parts: [
      { text: `Brand home:\n${summary}` },
      { text: `Existing References: ${existing.map((r) => r.name).join(", ") || "none"}` },
      { text: `Return the category and at most ${MAX_QUERIES} search queries.` },
    ],
    schema: QUERIES_SCHEMA,
  });
  const queries = [...new Set((plan.queries ?? []).map((q) => q.trim()).filter(Boolean))].slice(0, MAX_QUERIES);

  const skipped: ScoutResult["skipped"] = [];
  const sources: RawSource[] = [];
  for (const query of queries) {
    try {
      for (const s of await research(tavily, brand, query, { maxResults: resultsPerQuery }, now))
        if (!sources.some((x) => x.url === s.url)) sources.push(s);
    } catch (e) {
      skipped.push({ query, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  if (!sources.length) return { category: plan.category ?? "", queries, suggestions: [], skipped };

  const answer = await llm.json<SuggestAnswer>({
    task: SCOUT_TASKS.suggest,
    tier: "pro",
    system:
      "Suggest References for this Brand using only the numbered search results as evidence. For each, give a weight 0..1 (how strongly it should influence), a scope (channel or facet like tiktok.hook, visual.palette, copy.tone), concrete things to borrow and to avoid so it never overrides the Brand's own Rules, and the indices of the results that back it. Skip anything the Brand already references.",
    parts: [
      { text: `Brand home:\n${summary}` },
      { text: `Category: ${plan.category}\nExisting References: ${existing.map((r) => r.name).join(", ") || "none"}` },
      { text: `Search results:\n${sources.map((s, i) => `[${i}] ${s.url}\n${s.text}`).join("\n\n")}` },
      { text: `Return at most ${k} suggestions.` },
    ],
    schema: SUGGEST_SCHEMA,
  });

  const suggestions: ReferenceSuggestion[] = [];
  for (const s of answer.suggestions ?? []) {
    if (suggestions.length >= k) break;
    const evidence = [...new Set(s.evidence ?? [])]
      .filter((i) => Number.isInteger(i) && sources[i])
      .map((i) => ({ url: sources[i].url, title: String(sources[i].meta?.title ?? sources[i].url) }));
    if (!evidence.length) continue;
    const link = s.link || evidence[0].url;
    const id = [slugify(s.name ?? ""), host(link)];
    if (!s.name?.trim() || id.some((x) => x && known.has(x))) continue;
    const reference: Reference = {
      name: s.name.trim(),
      kind: isReferenceKind(s.kind) ? s.kind : "brand",
      weight: Math.round(Math.min(1, Math.max(0, Number(s.weight) || 0.5)) * 100) / 100,
      scope: (s.scope ?? []).length ? s.scope : ["*"],
      borrow: s.borrow ?? [],
      avoid: s.avoid ?? [],
      link,
      confidence: 0.5,
    };
    let proposal: Proposal;
    try {
      proposal = await proposeReference(store, {
        brand,
        reference,
        source: { kind: "web", detail: evidence[0].url },
        input: s.why,
        trigger: "reference",
        now: now(),
      });
    } catch {
      continue; // unusable suggestion (no borrow, bad scope): drop it rather than propose half a Reference
    }
    id.forEach((x) => x && known.add(x));
    suggestions.push({ reference, why: s.why, evidence, proposal });
  }
  return { category: plan.category ?? "", queries, suggestions, skipped };
}
