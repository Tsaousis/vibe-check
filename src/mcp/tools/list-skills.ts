import { defineTool, text } from "../types";

export const listSkillsTool = defineTool({
  name: "list_skills",
  title: "List this Brand's workflow Skills",
  description:
    "Lists the workflow, description, origin, path and Version of every available Skill. Use the description to choose which Skills match the task; several may be combined.",
  inputSchema: {},
  async handler(_, { brand, service }) {
    const skills = await service.listSkills(brand);
    const rendered = skills.length
      ? skills
          .map(
            (skill) =>
              `- ${skill.workflow}: ${skill.description || "(no description)"} [${skill.origin}; ${skill.path} v${skill.version}]`,
          )
          .join("\n")
      : "No workflow Skills are available.";
    return { result: text(rendered), summary: `${skills.length} workflow Skills` };
  },
});
