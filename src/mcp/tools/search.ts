import { z } from "zod";
import { defineTool, text } from "../types";

export const searchTool = defineTool({
  name: "search",
  title: "Search the Brand home",
  description: "Ranked keyword search over every current File. Returns the best Files with a snippet; read one with cat.",
  inputSchema: {
    query: z.string().min(1).describe("Keywords, e.g. 'video captions logo'"),
    limit: z.number().int().positive().max(50).optional().describe("Max results (default 5)"),
  },
  async handler({ query, limit }, { brand, store }) {
    const hits = await store.search(brand, query, { limit: limit ?? 5 });
    const body = hits.length
      ? hits.map((h, i) => `${i + 1}. ${h.path} (score ${h.score})\n   ${h.snippet}`).join("\n")
      : `No Files match "${query}". Try grep or ls.`;
    return { result: text(body), summary: `${hits.length} hits${hits[0] ? `, top ${hits[0].path}` : ""}` };
  },
});
