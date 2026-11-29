import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrandId } from "@/domain";
import type { BrandService } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import { brandPoliceInstruction } from "./brand-context";
import { tools } from "./tools";
import { errorText, type McpToolContext } from "./types";
import { can } from "@/lib/access-control";

export function serverInstructions(brand: BrandId): string {
  return [
    `This is the Brand home of "${brand}" in Vibe Check: the source of truth for how this Brand looks, sounds and behaves.`,
    `Read the Brand before creating anything: call get_brand first, then get_skill(channel) for the channel you make content for (tiktok, linkedin, instagram), get_direction for what the Brand is pushing now and get_references(goal) for what it borrows from.`,
    `Call get_brand_context(task) for the approved Rules and facts relevant to your task, each with its Sources; it returns nothing until a human has approved the Brand.`,
    `Use ls, cat, grep and search for anything else; start with README.md. Every Rule ends with a source tag [src: kind:detail].`,
    `Make the content with your own Creation skills (e.g. Remotion for TikTok video); this server gives you the Brand, not the format.`,
    `${brandPoliceInstruction()} Show the Verdict to the user.`,
    `Never edit the Brand home directly; suggest changes with propose_change.`,
  ].join("\n");
}

/** Builds an MCP server for one Brand with every tool from src/mcp/tools registered. */
export function createBrandMcpServer(ctx: McpToolContext): McpServer {
  const server = new McpServer(
    { name: `vibe-check-${ctx.brand}`, version: "0.1.0" },
    { instructions: serverInstructions(ctx.brand) },
  );

  for (const tool of tools) {
    const requiredPermission = tool.requiredPermission ?? "brand:read";
    if (!can(ctx.principal, requiredPermission)) continue;
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.inputSchema },
      async (args: Record<string, unknown>) => {
        let summary: string;
        let score: number | undefined;
        try {
          if (!can(ctx.principal, requiredPermission)) {
            summary = `forbidden: ${requiredPermission} required for ${ctx.principal.role}`;
            await logSafely(ctx, tool.name, args, summary);
            return errorText(summary);
          }
          const out = await tool.handler(args, ctx);
          summary = out.summary;
          score = out.score;
          await logSafely(ctx, tool.name, args, summary, score);
          return out.result;
        } catch (err) {
          summary = `error: ${(err as Error).message}`;
          await logSafely(ctx, tool.name, args, summary);
          return errorText(summary);
        }
      },
    );
  }
  return server;
}

async function logSafely(ctx: McpToolContext, tool: string, args: Record<string, unknown>, resultSummary: string, score?: number) {
  try {
    await ctx.store.logEvent({ brand: ctx.brand, client: ctx.client, tool, args, resultSummary, score: score ?? null });
  } catch (err) {
    console.error("Retrieval log write failed", err);
  }
}

export type { BrandStore, BrandService };
