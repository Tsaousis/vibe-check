import type { BrandId } from "@/domain";
import { formatSourceTag, parseRules } from "@/domain";
import type { BrandStore } from "@/brand-store";
import type { BrandAtom, BrandGraph, BrandPillar } from "@/intel/agents/onboarding";

const PILLAR_BY_FOLDER: Record<string, BrandPillar> = {
  identity: "identity",
  voice: "expression",
  direction: "strategy",
  references: "activation",
};

function pillarFor(path: string): BrandPillar | null {
  if (path === "README.md") return "dna";
  return PILLAR_BY_FOLDER[path.split("/")[0]] ?? null;
}

function statementOf(text: string): string {
  if (!text.startsWith("|")) return text;
  return text.split("|").map((c) => c.trim()).filter(Boolean).join(" · ");
}

/**
 * Builds a Brand graph offline from the sourced Rules already in the Brand home, so pre-built
 * demo Brands can be approved without a Gemini compile. Every atom keeps its Sources.
 */
export async function graphFromBrandHome(store: BrandStore, brand: BrandId, brandName: string, generatedAt: string): Promise<BrandGraph> {
  const atoms: BrandAtom[] = [];
  for (const entry of await store.listFiles(brand)) {
    const pillar = pillarFor(entry.path);
    if (!pillar || !entry.path.endsWith(".md")) continue;
    const file = await store.readFile(brand, entry.path);
    if (!file) continue;
    const topic = entry.path.replace(/\.md$/, "").split("/").at(-1)!;
    for (const rule of parseRules(file.content, entry.path)) {
      const statement = statementOf(rule.text.replace(/\*\*/g, ""));
      if (!statement) continue;
      atoms.push({
        id: `${brand}-${atoms.length + 1}`,
        pillar,
        topic,
        kind: "rule",
        statement,
        entities: [],
        relationships: [],
        sources: rule.sources.map((s) => formatSourceTag(s).slice(6, -1)),
        confidence: 0.9,
        stability: "slow",
      });
    }
  }
  return { version: 1, brand, brand_name: brandName, generated_at: generatedAt, atoms };
}
