import { z } from "zod";
import { isSourceKind, type RuleSource } from "@/domain";
import { defineTool, text } from "../types";

function parseSource(raw: string | undefined, client: string): RuleSource {
  if (raw && raw.trim()) {
    const trimmed = raw.trim();
    const colon = trimmed.indexOf(":");
    if (colon > 0) {
      const kind = trimmed.slice(0, colon).trim().toLowerCase();
      const detail = trimmed.slice(colon + 1).trim();
      if (isSourceKind(kind) && detail) return { kind, detail };
    }
    return { kind: "human", detail: trimmed };
  }
  return { kind: "human", detail: client };
}

export const proposeChangeTool = defineTool({
  name: "propose_change",
  title: "Propose a Brand change",
  description:
    "Suggest a new Rule or change to a Brand home File. Creates a pending Proposal for a human to review in Change reviews; never edits the Brand home directly.",
  requiredPermission: "brand:write",
  inputSchema: {
    path: z.string().min(1).describe("Target File path in the Brand home, e.g. 'voice/tone.md' or 'identity/imagery.md'"),
    change: z.string().min(1).describe("The Rule or change to propose for this File"),
    reason: z.string().min(1).describe("Why this change should be made"),
    source: z
      .string()
      .optional()
      .describe("Source of the suggestion, e.g. 'slack:#brand' or 'human:Head of Brand' (defaults to this Client agent)"),
  },
  async handler({ path, change, reason, source }, { brand, service, client, principal }) {
    const parsedSource = parseSource(source, client);
    const proposal = await service.propose(brand, "client_agent", {
      text: change,
      source: parsedSource,
      author: principal.name,
      context: { path, reason, client, mentioned: true },
    });
    if (!proposal) {
      return {
        result: text(
          `No Proposal created: the Curator found no lasting Brand Rule in this change. Rephrase it as a Rule (e.g. "Never show guests' faces.") and call propose_change again.`,
        ),
        summary: `no proposal for ${path}`,
      };
    }

    const lines = [
      `Proposal ${proposal.id} created (status: pending).`,
      `- File: ${proposal.changes.map((c) => c.path).join(", ")}`,
      `- Summary: ${proposal.summary}`,
      `- Reason: ${reason}`,
      `- Source: ${proposal.source.kind}:${proposal.source.detail}`,
      `A human must approve this Proposal in Change reviews before the File changes.`,
    ];
    return {
      result: text(lines.join("\n")),
      summary: `proposed ${proposal.id} for ${proposal.changes[0]?.path ?? path}`,
    };
  },
});
