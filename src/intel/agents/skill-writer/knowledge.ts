import { createHash } from "node:crypto";
import type { BrandStore } from "@/intel/brand-store";
import { extractRules, parseFile } from "@/intel/markdown";
import type { BrandId } from "@/intel/types";
import { APPROVAL_PATH, approvedGraph } from "@/intel/agents/onboarding/approval";
import { compiledPaths, GRAPH_PATH } from "@/intel/agents/onboarding/compiler";
import { BRAND_PILLARS, type AtomKind, type BrandPillar } from "@/intel/agents/onboarding/compiler-schema";
import { readConflicts } from "@/intel/agents/onboarding/conflicts";
import { CHANNELS, type Channel } from "./skills";

/** One approved, sourced piece of Brand knowledge a Skill may use. */
export interface SkillKnowledge {
  id: string;
  pillar: BrandPillar;
  topic: string;
  kind: AtomKind;
  statement: string;
  value?: string;
  entities: string[];
  /** Source tags as `kind:detail`. */
  sources: string[];
  confidence: number;
  /** Brand home File it lives in. */
  path: string;
}

export interface ApprovedKnowledge {
  brandName: string;
  knowledge: SkillKnowledge[];
}

/** Versions written by a human decision: an accepted Proposal or a settled Conflict. */
const HUMAN_APPROVED = /^(proposal|conflict):/;
/** Legacy folders whose accepted Rules map onto a pillar. */
const LEGACY_PILLAR: Record<string, BrandPillar> = { voice: "expression", direction: "activation" };

const CHANNEL_NAMES: Record<Channel, RegExp> = {
  tiktok: /\btik\s?tok\b/i,
  linkedin: /\blinked\s?in\b/i,
  instagram: /\b(instagram|insta)\b/i,
};
const MOTION = /\b(motion|animation|animated|video|videos|sound|sounds|audio|music|voice-?over|reels?)\b/i;
const NEGATIVE = /^(no|never|avoid|don't|do not)\b|\b(never|avoid|don't|do not)\b/i;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/[.!\s]+$/, "").trim();
const pillarOf = (path: string): BrandPillar | null => {
  const head = path.split("/")[0];
  return (BRAND_PILLARS as readonly string[]).includes(head) ? (head as BrandPillar) : (LEGACY_PILLAR[head] ?? null);
};
const topicOf = (path: string) => {
  const name = path.split("/").pop()!.replace(/\.md$/, "");
  return name === "README" ? "general" : name;
};

/** Rule lines of a File's current Version that were added by a human-approved Version. */
async function humanApprovedRules(store: BrandStore, brand: BrandId, path: string) {
  const history = await store.history(brand, path);
  let owner = new Map<string, string>();
  for (const v of history) {
    const next = new Map<string, string>();
    if (!v.deleted) {
      for (const line of v.content.split("\n")) if (line.trim()) next.set(line.trim(), owner.get(line.trim()) ?? v.source);
    }
    owner = next;
  }
  const current = history.at(-1);
  if (!current || current.deleted) return [];
  return extractRules(parseFile(current.content).body).filter((r) => HUMAN_APPROVED.test(owner.get(r.raw.trim()) ?? ""));
}

/**
 * Brand knowledge a Skill may be generated from: atoms of the approved Brand graph (without
 * either side of a Conflict) plus Rules a human accepted into a pillar File since. Throws unless
 * `.system/approval.json` approves the current graph.
 */
export async function loadApprovedKnowledge(store: BrandStore, brand: BrandId): Promise<ApprovedKnowledge> {
  const [approvalFile, graphFile] = await Promise.all([store.readFile(brand, APPROVAL_PATH), store.readFile(brand, GRAPH_PATH)]);
  const approved = approvedGraph(approvalFile?.content, graphFile);
  if (!approved.approved) throw new Error(`No Skills for ${brand}: ${approved.reason}`);

  const contested = new Set((await readConflicts(store, brand)).flatMap((c) => c.options.map((o) => norm(o.rule))));
  const atoms = approved.graph.atoms.filter((a) => !contested.has(norm(a.statement)));
  const paths = compiledPaths(atoms);
  const knowledge: SkillKnowledge[] = atoms.map((a) => ({
    id: a.id,
    pillar: a.pillar,
    topic: a.topic,
    kind: a.kind,
    statement: a.statement,
    ...(a.value ? { value: a.value } : {}),
    entities: a.entities,
    sources: a.sources,
    confidence: a.confidence,
    path: paths.get(a.id)!,
  }));

  const seen = new Set(knowledge.map((k) => norm(k.statement)));
  const files = (await store.listFiles(brand)).filter((p) => p.endsWith(".md") && pillarOf(p)).sort();
  for (const path of files) {
    for (const rule of await humanApprovedRules(store, brand, path)) {
      const key = norm(rule.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      knowledge.push({
        id: `r-${createHash("sha256").update(`${path}\n${key}`).digest("hex").slice(0, 12)}`,
        pillar: pillarOf(path)!,
        topic: topicOf(path),
        kind: "rule",
        statement: rule.text,
        entities: [],
        sources: rule.sources.map((s) => `${s.kind}:${s.detail}`),
        confidence: 1,
        path,
      });
    }
  }

  const rank = (p: BrandPillar) => BRAND_PILLARS.indexOf(p);
  knowledge.sort((a, b) => rank(a.pillar) - rank(b.pillar) || a.topic.localeCompare(b.topic) || a.id.localeCompare(b.id));
  return { brandName: approved.graph.brand_name || brand, knowledge };
}

/**
 * Whether a piece of knowledge belongs in a channel's Skill. Knowledge naming a channel goes only
 * to that channel; motion and sound only to video channels; DNA and Strategy only as Rules
 * (their facts stay behind `get_brand_context`); relationships never.
 */
export function relevantToChannel(k: SkillKnowledge, channel: Channel): boolean {
  if (k.kind === "relationship") return false;
  const text = [k.topic.replace(/-/g, " "), k.statement, k.value ?? "", ...k.entities].join(" ");
  const named = CHANNELS.filter((c) => CHANNEL_NAMES[c].test(text));
  if (named.length) return named.includes(channel);
  if (k.pillar === "dna" || k.pillar === "strategy") return k.kind === "rule";
  if (k.pillar === "identity" && MOTION.test(text)) return channel !== "linkedin";
  return true;
}

export const isAntiPattern = (k: SkillKnowledge) => k.kind === "rule" && NEGATIVE.test(k.statement.trim());
