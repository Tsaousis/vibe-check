import type { BrandId, FileVersion, FilePath } from "@/domain";
import { channelOfSkill, regenerateSkills, type Channel } from "@/intel/agents/skill-writer";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";
import { createRuleSectionSkillWriter, type SkillWriter } from "./skills";

/**
 * Skill writer (VIB-17): rewrites each affected SKILL.md from the whole Brand home with Gemini.
 * Falls back to the rule-section writer when the model is unavailable so an accepted Proposal still lands;
 * without a Proposal (Brand approval) the failure is thrown so the caller can report it.
 */
export function createAgentSkillWriter(deps: BrandServiceDeps): SkillWriter {
  const fallback = createRuleSectionSkillWriter(deps.store);
  return {
    async regenerate(brand: BrandId, skills: FilePath[], ctx) {
      const channels = [...new Set(skills.map((s) => channelOfSkill(brand, s)).filter((c): c is Channel => !!c))];
      if (!channels.length) return fallback.regenerate(brand, skills, ctx);
      try {
        const results = await regenerateSkills(intelDeps(deps), brand, { channels, source: ctx.source, author: ctx.author });
        const files = await Promise.all(results.filter((r) => r.changed).map((r) => deps.store.readFile(brand, r.path)));
        return files.filter((f): f is FileVersion => !!f);
      } catch (err) {
        if (!ctx.proposal) throw err;
        console.error("Skill writer failed; falling back to the rule-section writer", err);
        return fallback.regenerate(brand, skills, ctx);
      }
    },
  };
}
