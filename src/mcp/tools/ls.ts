import { z } from "zod";
import { defineTool, text } from "../types";

export const lsTool = defineTool({
  name: "ls",
  title: "List Files",
  description:
    "List the Files in this Brand home (like `ls -R`). Optionally pass a directory, e.g. `identity` or `skills`. Start with README.md.",
  inputSchema: {
    path: z.string().optional().describe("Directory inside the Brand home, e.g. 'identity'. Omit for the whole Brand home."),
  },
  async handler({ path }, { brand, store }) {
    const files = await store.listFiles(brand, { prefix: path });
    const body = files.length ? files.map((f) => f.path).join("\n") : `No Files under ${path || "/"}`;
    return { result: text(body), summary: `${files.length} files${path ? ` in ${path}` : ""}` };
  },
});
