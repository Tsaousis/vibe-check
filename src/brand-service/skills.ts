import type { BrandStore } from "@/brand-store";
import { stripSourceTags, type BrandId, type FilePath, type FileVersion, type Proposal } from "@/domain";
import { ruleLine } from "./propose";

/**
 * Regenerates Skills after a Proposal is accepted or the Brand is approved. The Skill writer
 * agent (VIB-17) can replace the default by passing `skillWriter` in BrandServiceDeps.
 */
export interface SkillWriter {
  regenerate(brand: BrandId, skills: FilePath[], ctx: { proposal?: Proposal; source: string; author: string }): Promise<FileVersion[]>;
}

const START = "<!-- vibe-check:rules -->";
const END = "<!-- /vibe-check:rules -->";

/**
 * Minimal Skill writer: keeps a managed "Brand rules (always)" section in each SKILL.md
 * with every Rule accepted from a Proposal, so Client agents see them in the Skill itself.
 */
export function createRuleSectionSkillWriter(store: BrandStore): SkillWriter {
  return {
    async regenerate(brand, skills, { proposal, source, author }) {
      const written: FileVersion[] = [];
      if (!proposal) return written;
      for (const path of skills) {
        const current = await store.readFile(brand, path);
        if (!current) continue;
        const replaced = Object.values((proposal.context?.replaces ?? {}) as Record<string, string>);
        const content = withRules(current.content, proposal.rules.map(ruleLine), replaced);
        if (content === current.content) continue;
        written.push(await store.writeFile({ brand, path, content, source, author }));
      }
      return written;
    },
  };
}

/**
 * Merges Rule lines into the managed section, dropping lines for Rules that were `replaced`.
 * A new section goes right after the Skill's title, before its steps, so the final
 * brand-police step still comes last.
 */
export function withRules(content: string, lines: string[], replaced: string[] = []): string {
  const start = content.indexOf(START);
  const end = content.indexOf(END);
  const existing = start >= 0 && end > start ? content.slice(start + START.length, end).split("\n").filter((l) => l.trim()) : [];
  const needles = replaced.map((r) => stripSourceTags(r).toLowerCase()).filter(Boolean);
  const merged = existing.filter((l) => !needles.some((n) => l.toLowerCase().includes(n)));
  for (const l of lines) if (!merged.includes(l)) merged.push(l);
  const block = `${START}\n${merged.join("\n")}\n${END}`;
  if (start >= 0 && end > start) return content.slice(0, start) + block + content.slice(end + END.length);
  const section = `## Brand rules (always)\n\nThese override any step below. Regenerated from the Brand home on every accepted Proposal.\n\n${block}\n`;
  const title = content.match(/^#\s.*$/m);
  if (!title) return `${content.replace(/\s+$/, "")}\n\n${section}`;
  const at = title.index! + title[0].length;
  return `${content.slice(0, at)}\n\n${section}\n${content.slice(at).replace(/^\s+/, "")}`;
}
