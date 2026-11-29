import { z } from "zod";
import { BRAND_CONTEXT_DEFAULT_LIMIT, BRAND_CONTEXT_MAX_LIMIT, brandContextSummary } from "@/brand-service";
import { brandPoliceInstruction } from "../brand-context";
import { defineTool, text } from "../types";

const PILLARS = ["dna", "strategy", "identity", "expression", "activation"] as const;

export const getBrandContextTool = defineTool({
  name: "get_brand_context",
  title: "Get the approved Brand Rules for a task",
  description:
    "Returns only the approved Brand's Rules and facts relevant to your task, each with its Sources, Confidence, pillar and File path. Empty until a human has approved the Brand.",
  inputSchema: {
    task: z.string().min(1).describe("What you are making, e.g. 'TikTok caption for the spring campaign'"),
    limit: z.number().int().positive().max(BRAND_CONTEXT_MAX_LIMIT).optional().describe(`Max atoms (default ${BRAND_CONTEXT_DEFAULT_LIMIT})`),
    pillars: z.array(z.enum(PILLARS)).optional().describe("Only these pillars: dna, strategy, identity, expression, activation"),
  },
  async handler({ task, limit, pillars }, { brand, service, client }) {
    const ctx = await service.brandContext(brand, task, { limit, pillars, client, log: false });
    const body = !ctx.approved
      ? `No approved Brand context for ${brand} (${ctx.reason}). Do not invent Brand Rules; ask a human to approve the Brand.`
      : ctx.atoms.length
        ? [
            `# ${brand}: ${ctx.atoms.length} of ${ctx.total} relevant atoms (approved graph v${ctx.approval?.graph_version} by ${ctx.approval?.approved_by})`,
            ...ctx.atoms.map(
              (a, i) =>
                `${i + 1}. [${a.kind}] ${a.statement}${a.value ? ` \`${a.value}\`` : ""}\n   ${a.pillar}/${a.topic} in ${a.path}; confidence ${a.confidence}; sources: ${a.sources.map((s) => `${s.kind}:${s.detail}`).join(", ")}`,
            ),
            "",
            brandPoliceInstruction(),
          ].join("\n")
        : `No approved Brand atoms match "${task}". Try other words or get_brand.`;
    return { result: { ...text(body), structuredContent: { ...ctx } }, summary: brandContextSummary(ctx) };
  },
});
