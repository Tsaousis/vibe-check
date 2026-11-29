import { z } from "zod";
import { brandPoliceInstruction, CHANNELS } from "../brand-context";
import { defineTool, errorText, text } from "../types";

export const getSkillTool = defineTool({
  name: "get_skill",
  title: "Get this Brand's Skill for a workflow",
  description:
    "Returns a workflow Skill (SKILL.md). Pass workflow after list_skills; legacy clients may still pass channel.",
  inputSchema: {
    workflow: z.string().min(3).optional().describe("Workflow such as social/create-tiktok"),
    channel: z.enum(CHANNELS).optional().describe("Legacy shortcut: tiktok | linkedin | instagram"),
  },
  async handler({ workflow, channel }, { brand, service }) {
    const requested = workflow ?? (channel ? `social/create-${channel === "linkedin" || channel === "instagram" ? `${channel}-post` : channel}` : "");
    if (!requested) {
      return { result: errorText("Pass a workflow from list_skills."), summary: "missing workflow" };
    }
    const file = await service.getSkill(brand, requested).catch(() => null);
    const footer = `\n\n---\nIMPORTANT: ${brandPoliceInstruction(channel ?? requested.split("/").at(-1))}`;
    if (!file) {
      return {
        result: errorText(`No ${requested} Skill for ${brand} yet.${footer}`),
        summary: `missing ${requested} skill`,
      };
    }
    return { result: text(`${file.content.trimEnd()}${footer}`), summary: `${file.path} v${file.version}` };
  },
});
