import type { FileChange, Proposal } from "@/domain";
import { getLlm, getResearch, type Llm, type Research } from "@/ai";
import { getBrandStore, type BrandStore } from "@/brand-store";
import { canvaTargetOptions } from "@/connectors/canva";
import { onboardCanva } from "./canva";
import { onboardFigma } from "./figma";
import { onboardNotion } from "./notion";
import { buildChanges, propose } from "./propose";
import type { SkillWriter } from "./skills";
import { createAgentSkillWriter } from "./agent-skills";
import { onboardWebsite } from "./onboard";
import { answerConflict } from "./answer-conflict";
import { approveBrand } from "./approve";
import { syncAcceptedProposal } from "./graph-sync";
import { police } from "./police";
import { scoutReferences } from "./scout-references";
import { createStudioFeedbackProposal } from "./studio-feedback";
import { importBrandbook } from "./import-brandbook";
import { slackSyncStatus, syncSlackSource } from "./sync-slack";
import { connectedSourceSyncStatus } from "./sync-connected-source";
import { syncNotionSource } from "./sync-notion";
import { syncFigmaSource } from "./sync-figma";
import { syncCanvaSource } from "./sync-canva";
import { createSlackClient, type SlackClient } from "@/connectors/slack";
import { slackConfig, slackSourceConfig } from "@/lib/env";
import { retrieveBrandContext } from "./brand-context";
import { getWorkflowSkill, listWorkflowSkills, saveWorkflowSkill } from "./workflow-skills";
import type { BrandService } from "./types";

export type * from "./types";
export type { SkillWriter } from "./skills";
export type { StudioFeedbackInput } from "./studio-feedback";
export { createStudioFeedbackProposal } from "./studio-feedback";
export { recordProposal } from "./record";
export { approvalState, ApprovalError, BRAND_GRAPH_PATH } from "./approve";
export { getClientsDashboard, CLIENTS_EVENT_LIMIT } from "./clients-dashboard";
export { APPROVAL_PATH, BRAND_CONTEXT_DEFAULT_LIMIT, BRAND_CONTEXT_MAX_LIMIT, brandContextSummary } from "./brand-context";
export { seedClientsDemo, RetrievalLogNotEmptyError } from "./seed-clients-demo";
export type { SaveWorkflowSkillInput, WorkflowSkill, WorkflowSkillOrigin } from "./workflow-skills";
export { assertWorkflow, workflowSkillPath } from "./workflow-skills";

export interface BrandServiceDeps {
  store: BrandStore;
  llm: Llm;
  research: Research;
  /** Regenerates Skills on accept; defaults to the agent Skill writer (rule-section writer as fallback). */
  skillWriter?: SkillWriter;
  /** Read-only Slack access for the Slack Source; absent when SLACK_BOT_TOKEN is not set. */
  slack?: SlackClient;
}

export class NotImplementedError extends Error {
  constructor(op: string, ticket: string) {
    super(`brand-service.${op} is not implemented yet (${ticket})`);
    this.name = "NotImplementedError";
  }
}

/**
 * Wires the brand-service operations. Each operation lives in its own file under
 * src/brand-service/ (onboard.ts, propose.ts, police.ts, ...).
 */
export function createBrandService(deps: BrandServiceDeps): BrandService {
  const { store, llm } = deps;
  const skillWriter = deps.skillWriter ?? createAgentSkillWriter(deps);

  return {
    async *onboard(brand, url, options = {}) {
      // Figma- or Canva-only onboarding ("Connect my sources" with just that toggle) runs the real connector.
      const connectors = options.connectors ?? [];
      if (connectors.length === 1 && connectors[0] === "figma") {
        yield* onboardFigma({ store }, brand, options.targets?.figma ?? url);
        return;
      }
      if (connectors.length === 1 && connectors[0] === "notion" && options.targets?.notion) {
        yield* onboardNotion({ store, llm }, brand, options.targets.notion);
        return;
      }
      if (connectors.length === 1 && connectors[0] === "canva") {
        yield* onboardCanva({ store, llm }, brand, canvaTargetOptions(options.targets?.canva));
        return;
      }
      yield* onboardWebsite(deps, brand, url, options);
    },

    importBrandbook(brand, input) {
      return importBrandbook({ store, llm }, brand, input);
    },

    answerConflict: (brand, answer) => answerConflict(deps, brand, answer),

    propose: (brand, trigger, input) => propose(deps, brand, trigger, input),

    studioFeedback: (brand, input) => createStudioFeedbackProposal(store, brand, input),

    /**
     * Applies a pending Proposal: writes one Version per change, regenerates the affected
     * Skills and records the decision. Edited rules without changes get their changes rebuilt.
     */
    async accept(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      const { replaces: editedReplaces, ...rest } = opts.edits ?? {};
      const replaces = editedReplaces ?? (pending.context?.replaces as Record<string, string> | undefined) ?? {};
      const context = editedReplaces ? { context: { ...pending.context, replaces } } : {};
      const rebuilt = !opts.edits
        ? undefined
        : rest.rules && !rest.changes
          ? { ...rest, ...context, changes: await buildChanges(store, brand, rest.rules.map((r) => ({ ...r, path: r.path ?? pending.changes[0]?.path })), replaces) }
          : { ...rest, ...context };
      const edits = rebuilt?.changes ? { ...rebuilt, changes: onlyProposedFiles(pending, rebuilt.changes) } : rebuilt;
      const proposal: Proposal = { ...pending, ...edits };
      const written = [];
      for (const change of proposal.changes) {
        written.push(
          await store.writeFile({
            brand,
            path: change.path,
            content: change.content,
            source: `proposal:${proposalId}`,
            author: opts.decidedBy ?? "human",
          }),
        );
      }
      written.push(...(await syncAcceptedProposal(store, brand, proposal, replaces, { author: opts.decidedBy ?? "human" })));
      const skillVersions = await skillWriter.regenerate(brand, proposal.affectedSkills, {
        proposal,
        source: `proposal:${proposalId}`,
        author: "skill-writer",
      });
      written.push(...skillVersions);
      const regeneratedSkills = skillVersions.map((v) => v.path);
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "accepted",
        payload: { decidedBy: opts.decidedBy ?? "human", proposal: edits ?? {}, edited: Boolean(edits), regeneratedSkills },
      });
      return { proposal: { ...proposal, status: "accepted" }, written, regeneratedSkills };
    },

    async reject(brand, proposalId, opts = {}) {
      const pending = await store.getProposal(brand, proposalId);
      if (!pending) throw new Error(`Proposal ${proposalId} not found`);
      if (pending.status !== "pending") throw new Error(`Proposal ${proposalId} is already ${pending.status}`);
      await store.appendProposalEvent({
        proposalId,
        brand,
        status: "rejected",
        payload: { decidedBy: opts.decidedBy ?? "human", reason: opts.reason ?? "" },
      });
      return { ...pending, status: "rejected" };
    },

    police: (brand, kind, content, opts) => police(deps, brand, kind, content, opts),

    scoutReferences: (brand, opts) => scoutReferences(deps, brand, opts),

    syncSlack: (brand, { propose: curate = slackSourceConfig().propose, ...opts } = {}) =>
      syncSlackSource(deps, brand, {
        ...opts,
        propose: curate
          ? (source) =>
              propose(deps, brand, "slack", {
                text: source.text,
                source: { kind: "slack", detail: source.url.replace(/^https?:\/\//, "") },
                context: { trigger: "slack · Source sync", permalink: source.url },
              })
          : undefined,
      }),

    slackSyncStatus: (brand) => slackSyncStatus(deps, brand),
    syncNotion: (brand, targets, options) => syncNotionSource({ store, llm }, brand, targets, options),
    syncFigma: (brand, target, options) => syncFigmaSource({ store, llm }, brand, target, options),
    syncCanva: (brand, options) => syncCanvaSource({ store, llm }, brand, options),
    sourceSyncStatus: (brand, kind) => connectedSourceSyncStatus(store, brand, kind),
    listSkills: (brand) => listWorkflowSkills(store, brand),
    saveSkill: (brand, input) => saveWorkflowSkill(store, brand, input),
    getSkill: (brand, workflow) => getWorkflowSkill(store, brand, workflow),

    approve: (brand, opts) => approveBrand({ store, skillWriter }, brand, opts),

    brandContext: (brand, task, opts) => retrieveBrandContext(deps, brand, task, opts),
  };
}

/** Edits may change the content of the Files a Proposal touches, never add other Files. */
function onlyProposedFiles(pending: Proposal, changes: FileChange[]): FileChange[] {
  const proposed = new Map(pending.changes.map((c) => [c.path, c]));
  return changes.map((c) => {
    const original = proposed.get(c.path);
    if (!original) throw new Error(`Invalid edit: ${c.path} is not part of Proposal ${pending.id}`);
    return { ...c, baseVersion: original.baseVersion };
  });
}

const globalForService = globalThis as unknown as { __vibeBrandService?: BrandService };

export function getBrandService(): BrandService {
  return (globalForService.__vibeBrandService ??= createBrandService({
    store: getBrandStore(),
    llm: getLlm(),
    research: getResearch(),
    slack: slackConfig().botToken ? createSlackClient(slackConfig().botToken) : undefined,
  }));
}
