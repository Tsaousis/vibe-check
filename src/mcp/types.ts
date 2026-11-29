import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ZodRawShape, z } from "zod";
import type { BrandId } from "@/domain";
import type { BrandService } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import type { AccessPermission, AccessPrincipal } from "@/lib/access-control";

export interface McpToolContext {
  brand: BrandId;
  store: BrandStore;
  service: BrandService;
  /** Client agent identifier for the Retrieval log. */
  client: string;
  principal: AccessPrincipal;
}

export interface McpToolResult {
  /** What the Client agent receives. */
  result: CallToolResult;
  /** One-line summary for the Retrieval log. */
  summary: string;
  /** brand-police score, if any. */
  score?: number;
}

/**
 * One MCP tool. Put each tool in its own file under src/mcp/tools/ and add it to
 * src/mcp/tools/index.ts. Every call is logged to the Retrieval log automatically.
 */
export interface McpTool<S extends ZodRawShape = ZodRawShape> {
  name: string;
  title?: string;
  description: string;
  requiredPermission?: AccessPermission;
  inputSchema: S;
  handler(args: z.infer<z.ZodObject<S>>, ctx: McpToolContext): Promise<McpToolResult>;
}

export function defineTool<S extends ZodRawShape>(tool: McpTool<S>): McpTool<S> {
  return tool;
}

export function text(t: string): CallToolResult {
  return { content: [{ type: "text", text: t }] };
}

export function errorText(t: string): CallToolResult {
  return { content: [{ type: "text", text: t }], isError: true };
}
