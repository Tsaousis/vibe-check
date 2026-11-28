import { z } from "zod";
import { brandPoliceInstruction, CHANNELS, getSkillFile } from "../brand-context";
import { defineTool, errorText, text } from "../types";

export const getSkillTool = defineTool({
  name: "get_skill",
  title: "Get this Brand's Skill for a channel",
  description:
    "Returns this Brand's Skill (SKILL.md) for tiktok, linkedin or instagram. Use it together with your own Creation skill (e.g. Remotion for TikTok) so the output is made for this Brand.",
  inputSchema: {
    channel: z.enum(CHANNELS).describe("tiktok | linkedin | instagram"),
  },
  async handler({ channel }, { brand, store }) {
    const file = await getSkillFile(store, brand, channel);
    const footer = `\n\n---\nIMPORTANT: ${brandPoliceInstruction(channel)}`;
    if (!file) {
      return {
        result: errorText(`No ${channel} Skill for ${brand} yet. Use get_brand and get_direction instead.${footer}`),
        summary: `missing ${channel} skill`,
      };
    }
    return { result: text(`${file.content.trimEnd()}${footer}`), summary: `${file.path} v${file.version}` };
  },
});
