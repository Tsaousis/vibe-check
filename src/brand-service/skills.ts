import type { BrandStore } from "@/brand-store";
import type { BrandId, FilePath, FileVersion, Proposal } from "@/domain";
import { ruleLine } from "./propose";

/**
 * Regenerates Skills after a Proposal is accepted. The Skill writer agent (VIB-17) can
 * replace the default by passing `skillWriter` in BrandServiceDeps.
 */
export interface SkillWriter {
  regenerate(brand: BrandId, skills: FilePath[], ctx: { proposal: Proposal; author: string }): Promise<FileVersion[]>;
}

const START = "<!-- vibe-check:rules -->";
const END = "<!-- /vibe-check:rules -->";

/**
 * Minimal Skill writer: keeps a managed "Brand rules (always)" section in each SKILL.md
 * with every Rule accepted from a Proposal, so Client agents see them in the Skill itself.
 */
export function createRuleSectionSkillWriter(store: BrandStore): SkillWriter {
  return {
    async regenerate(brand, skills, { proposal, author }) {
      const written: FileVersion[] = [];
      for (const path of skills) {
        const current = await store.readFile(brand, path);
        if (!current) continue;
        const content = withRules(current.content, proposal.rules.map(ruleLine));
        if (content === current.content) continue;
        written.push(await store.writeFile({ brand, path, content, source: `proposal:${proposal.id}`, author }));
      }
      return written;
    },
  };
}

export function withRules(content: string, lines: string[]): string {
  const start = content.indexOf(START);
  const end = content.indexOf(END);
  const existing = start >= 0 && end > start ? content.slice(start + START.length, end).split("\n").filter((l) => l.trim()) : [];
  const merged = [...existing];
  for (const l of lines) if (!merged.includes(l)) merged.push(l);
  const block = `${START}\n${merged.join("\n")}\n${END}`;
  if (start >= 0 && end > start) return content.slice(0, start) + block + content.slice(end + END.length);
  return `${content.replace(/\s+$/, "")}\n\n## Brand rules (always)\n\nThese override any step above. Regenerated from the Brand home on every accepted Proposal.\n\n${block}\n`;
}
