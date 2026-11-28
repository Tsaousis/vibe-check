import { z } from "zod";
import { MAX_GREP_PATTERN } from "@/brand-store";
import { defineTool, text } from "../types";

export const grepTool = defineTool({
  name: "grep",
  title: "Grep the Brand home",
  description: "Search every current File line by line with a regex (or plain text). Returns `path:line: text` like grep -n.",
  inputSchema: {
    pattern: z.string().min(1).max(MAX_GREP_PATTERN).describe("Regex or plain text, e.g. 'never' or '#[0-9A-F]{6}'"),
    path: z.string().optional().describe("Only Files under this directory, e.g. 'identity'"),
    ignore_case: z.boolean().optional().describe("Case-insensitive match (default true)"),
    limit: z.number().int().positive().max(500).optional().describe("Max matching lines (default 100)"),
  },
  async handler({ pattern, path, ignore_case, limit }, { brand, store }) {
    const matches = await store.grep(brand, pattern, { prefix: path, ignoreCase: ignore_case ?? true, limit: limit ?? 100 });
    const body = matches.length ? matches.map((m) => `${m.path}:${m.line}: ${m.text}`).join("\n") : `No matches for ${pattern}`;
    return { result: text(body), summary: `${matches.length} matches for ${pattern}` };
  },
});
