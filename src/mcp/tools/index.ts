import type { McpTool } from "../types";
import { brandPoliceTool } from "./brand-police";
import { catTool } from "./cat";
import { getBrandTool } from "./get-brand";
import { getBrandContextTool } from "./get-brand-context";
import { getDirectionTool } from "./get-direction";
import { getReferencesTool } from "./get-references";
import { getSkillTool } from "./get-skill";
import { listSkillsTool } from "./list-skills";
import { grepTool } from "./grep";
import { lsTool } from "./ls";
import { proposeChangeTool } from "./propose-change";
import { searchTool } from "./search";
import { decideChangeTool } from "./decide-change";

/** Every MCP tool exposed per Brand. One import + one entry per tool file. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const tools: McpTool<any>[] = [
  getBrandTool,
  getBrandContextTool,
  listSkillsTool,
  getSkillTool,
  getDirectionTool,
  getReferencesTool,
  brandPoliceTool,
  lsTool,
  catTool,
  grepTool,
  searchTool,
  proposeChangeTool,
  decideChangeTool,
];
