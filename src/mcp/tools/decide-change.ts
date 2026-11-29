import { z } from "zod";
import { defineTool, text } from "../types";

export const decideChangeTool = defineTool({
  name: "decide_change",
  title: "Approve or reject a Brand Change Review",
  description:
    "Approves or rejects a pending Proposal. Only an authorized Brand owner or manager, or an agent explicitly delegated brand:approve, may call this.",
  requiredPermission: "brand:approve",
  inputSchema: {
    proposal_id: z.string().uuid(),
    action: z.enum(["approve", "reject"]),
    reason: z.string().max(400).optional(),
  },
  async handler({ proposal_id, action, reason }, { brand, service, principal }) {
    if (action === "approve") {
      const result = await service.accept(brand, proposal_id, { decidedBy: principal.name });
      return {
        result: text(
          `Proposal ${proposal_id} accepted by ${principal.name}. ${result.written.length} File Versions written and ${result.regeneratedSkills.length} Skills regenerated.`,
        ),
        summary: `accepted ${proposal_id} as ${principal.subject}`,
      };
    }
    await service.reject(brand, proposal_id, { decidedBy: principal.name, reason });
    return {
      result: text(`Proposal ${proposal_id} rejected by ${principal.name}.`),
      summary: `rejected ${proposal_id} as ${principal.subject}`,
    };
  },
});
