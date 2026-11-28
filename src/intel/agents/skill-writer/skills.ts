import type { BrandId } from "@/intel/types";

export const CHANNELS = ["tiktok", "linkedin", "instagram"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Stable Llm task name (fixtures are keyed by it). */
export const SKILL_WRITER_TASK = "skill-writer.skill";

export const skillName = (brand: BrandId, channel: Channel) => `${brand}-${channel}`;
export const skillPath = (brand: BrandId, channel: Channel) => `skills/${skillName(brand, channel)}/SKILL.md`;

/** `arbio-tiktok` or `skills/arbio-tiktok/SKILL.md` -> `tiktok`. */
export function channelOfSkill(brand: BrandId, skill: string): Channel | null {
  const name = skill.replace(/^skills\//, "").replace(/\/SKILL\.md$/, "");
  return CHANNELS.find((c) => name === skillName(brand, c)) ?? null;
}
