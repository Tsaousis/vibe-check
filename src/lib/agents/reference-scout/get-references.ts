import type { BrandStore } from "@/lib/brand-store";
import { formatSourceTag } from "@/lib/markdown";
import type { BrandId } from "@/lib/types";
import { listReferences, referenceSource, type ReferenceKind } from "./reference";

export const RULES_WIN =
  "Brand Rules always win. Use a Reference only where its scope matches, borrow only what it lists, in proportion to its share, and drop anything that contradicts a Rule.";

const CHANNELS = new Set(["tiktok", "linkedin", "instagram", "youtube", "web", "email", "print"]);

export interface ReferenceMatch {
  path: string;
  name: string;
  kind: ReferenceKind;
  weight: number;
  /** Scopes that matched the goal. */
  scope: string[];
  /** Fraction of the borrowed influence this Reference gets for the goal (shares sum to 1). */
  share: number;
  borrow: string[];
  avoid: string[];
  link?: string;
  source: string;
}

export interface GetReferencesResult {
  goal: string;
  rulesWin: string;
  references: ReferenceMatch[];
}

const tokens = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));

/**
 * How well one scope entry fits a goal, 0..1. Channel scopes (`tiktok.hook`) are bounded to that
 * channel; facet scopes (`visual.palette`) apply to every channel, more so when the goal names them.
 */
function scopeFit(entry: string, goal: Set<string>, goalChannels: string[]): number {
  if (entry === "*" || entry === "all") return 0.5;
  const [head, ...rest] = entry.split(/[.:/]/).filter(Boolean);
  if (!head) return 0;
  if (CHANNELS.has(head)) {
    if (!goalChannels.length) return 0.25;
    if (!goal.has(head)) return 0;
    return !rest.length || rest.some((r) => goal.has(r)) ? 1 : 0.75;
  }
  return [head, ...rest].some((s) => goal.has(s)) ? 1 : 0.5;
}

/** References for a goal (e.g. "tiktok hook for Kreuzberg apartments"), ranked by weight × scope fit. */
export async function getReferences(store: BrandStore, brand: BrandId, goal: string, k = 3): Promise<GetReferencesResult> {
  const goalTokens = tokens(goal);
  const goalChannels = [...goalTokens].filter((t) => CHANNELS.has(t));
  const scored = (await listReferences(store, brand)).flatMap((ref) => {
    const fits = ref.scope.map((s) => [s, scopeFit(s, goalTokens, goalChannels)] as const);
    const fit = Math.max(0, ...fits.map(([, f]) => f));
    const score = ref.weight * fit;
    if (score <= 0 || !ref.borrow.length) return [];
    return [{ ref, score, scope: fits.filter(([, f]) => f === fit).map(([s]) => s) }];
  });
  const top = scored.sort((a, b) => b.score - a.score || a.ref.name.localeCompare(b.ref.name)).slice(0, Math.max(0, k));
  const total = top.reduce((s, x) => s + x.score, 0);
  return {
    goal,
    rulesWin: RULES_WIN,
    references: top.map(({ ref, score, scope }) => ({
      path: ref.path,
      name: ref.name,
      kind: ref.kind,
      weight: ref.weight,
      scope,
      share: Math.round((score / total) * 100) / 100,
      borrow: ref.borrow,
      avoid: ref.avoid,
      ...(ref.link ? { link: ref.link } : {}),
      source: formatSourceTag(referenceSource(ref)),
    })),
  };
}
