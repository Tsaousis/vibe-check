import type { McpTool } from "../types";
import { catTool } from "./cat";
import { lsTool } from "./ls";

/** Every MCP tool exposed per Brand. One import + one entry per tool file. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const tools: McpTool<any>[] = [lsTool, catTool];
