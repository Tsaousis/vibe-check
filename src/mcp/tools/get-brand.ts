import { z } from "zod";
import { formatBrandSummary, getBrandSummary } from "../brand-context";
import { defineTool, text } from "../types";

export const getBrandTool = defineTool({
  name: "get_brand",
  title: "Get the Brand",
  description:
    "Call this first. Compact summary of the Brand: one-liner, colour tokens, typography, voice and the top Rules with their Sources.",
  inputSchema: {
    max_rules: z.number().int().positive().max(50).optional().describe("Max Rules to include (default 10)"),
  },
  async handler({ max_rules }, { brand, store }) {
    const summary = await getBrandSummary(store, brand, { maxRules: max_rules });
    return {
      result: text(formatBrandSummary(summary)),
      summary: `${summary.colors.length} colours, ${summary.topRules.length} rules, ${summary.skills.length} skills`,
    };
  },
});
