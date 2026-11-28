import { z } from "zod";
import { getReferences } from "../brand-context";
import { defineTool, text } from "../types";

export const getReferencesTool = defineTool({
  name: "get_references",
  title: "Get References for a goal",
  description:
    "References (outside brands, posts, films, philosophies) this Brand borrows from, ranked by weight and fit for your goal, with what to borrow and avoid. The Brand's own Rules always win.",
  inputSchema: {
    goal: z.string().min(1).describe("What you are making, e.g. 'TikTok about winter stays in Kreuzberg'"),
    k: z.number().int().positive().max(20).optional().describe("How many References (default 3)"),
  },
  async handler({ goal, k }, { brand, store }) {
    const refs = await getReferences(store, brand, goal, k ?? 3);
    if (!refs.length) return { result: text(`${brand} has no References yet. Follow the Brand Rules (get_brand).`), summary: "0 refs" };
    const body = [
      `References for "${goal}" (weight 0-1; the Brand's own Rules always win over these):`,
      ...refs.map((r) => `\n## ${r.name} (weight ${r.weight}${r.scope ? `, scope: ${r.scope}` : ""}) - ${r.path}\n${r.body}`),
    ].join("\n");
    return { result: text(body), summary: `${refs.length} refs: ${refs.map((r) => r.path).join(", ")}` };
  },
});
