import { z } from "zod";
import { defineTool, errorText, text } from "../types";

export const catTool = defineTool({
  name: "cat",
  title: "Read a File",
  description: "Read one File of this Brand home (raw Markdown with frontmatter). Optionally read an older Version.",
  inputSchema: {
    path: z.string().describe("File path, e.g. 'identity/colors.md'"),
    version: z.number().int().positive().optional().describe("Version number; omit for the current File"),
  },
  async handler({ path, version }, { brand, store }) {
    const file = await store.readFile(brand, path, version);
    if (!file) return { result: errorText(`No such File: ${path}`), summary: `missing ${path}` };
    return { result: text(file.content), summary: `${file.path} v${file.version}` };
  },
});
