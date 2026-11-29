import type { BrandService } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import type { BrandId, Proposal, Rule } from "@/domain";
import { decidedBlocks, proposalBlocks, type SlackBlock } from "./blocks";
import { answerQuestion, explainRule, routeIntent, validateContent, type SlackFile } from "./intents";

/**
 * Slack-free core of the Curator bot. Mentions are routed to an answer, a brand-police check, a Rule
 * explanation, or (by default) message -> Proposal -> Change review.
 * bot.ts wires these to @slack/bolt; tests call them directly.
 */

export interface SlackMessage {
  brand: BrandId;
  text: string;
  /** Slack user id and display name of the author. */
  user: string;
  userName: string;
  channel: string;
  channelName: string;
  ts: string;
  threadTs?: string;
  /** Our bot user id, to detect mentions. */
  botUserId?: string;
  date?: Date;
  /** Files shared with the message (images can be checked against the Brand). */
  files?: SlackFile[];
}

export type FlowResult =
  | { kind: "ignore" }
  | { kind: "reply"; text: string }
  | { kind: "proposal"; proposal: Proposal; text: string; blocks: SlackBlock[] };

export interface SlackReply {
  text: string;
  blocks: SlackBlock[];
}

export interface FlowOptions {
  /** Whether untagged messages in this channel are read. */
  isWatched: (channelName: string) => boolean;
  /** Reads the Brand home to answer questions and explain Rules; without it every mention is taste to propose. */
  store?: BrandStore;
  /** Downloads a shared Slack file (bot token, files:read). */
  download?: (url: string) => Promise<Uint8Array>;
}

export const NOTHING_TO_ADD =
  "Nothing to add to the Brand home from that. Tell me how the Brand does or doesn't do something (e.g. \"no faces of guests\") and I'll propose it.";

export function isMention(text: string, botUserId?: string): boolean {
  return (botUserId ? text.includes(`<@${botUserId}>`) : false) || /(^|\s)@vibe-?check\b/i.test(text);
}

export function stripMention(text: string, botUserId?: string): string {
  let out = text;
  if (botUserId) out = out.split(`<@${botUserId}>`).join(" ");
  return out.replace(/(^|\s)@vibe-?check\b[:,]?/gi, " ").replace(/\s+/g, " ").trim();
}

/** Rough small-talk filter so we don't call Gemini for "lol" or "thanks!" in watched channels. */
function tooShortForTaste(text: string): boolean {
  return text.split(/\s+/).filter(Boolean).length < 4;
}

export async function handleMessage(service: BrandService, msg: SlackMessage, opts: FlowOptions): Promise<FlowResult> {
  const mentioned = isMention(msg.text, msg.botUserId);
  if (!mentioned && !opts.isWatched(msg.channelName)) return { kind: "ignore" };
  const text = mentioned ? stripMention(msg.text, msg.botUserId) : msg.text.trim();
  const files = msg.files ?? [];
  if (mentioned) {
    const intent = routeIntent(text, files);
    if (intent === "validate") return { kind: "reply", text: await validateContent(service, msg.brand, text, files, opts.download) };
    if (opts.store && intent === "ask") return { kind: "reply", text: await answerQuestion(service, opts.store, msg.brand, text) };
    if (opts.store && intent === "explain") return { kind: "reply", text: await explainRule(service, opts.store, msg.brand, text) };
  }
  if (!text || (!mentioned && tooShortForTaste(text))) return mentioned ? { kind: "reply", text: NOTHING_TO_ADD } : { kind: "ignore" };

  const date = (msg.date ?? new Date()).toISOString().slice(0, 10);
  const proposal = await service.propose(msg.brand, "slack", {
    text,
    author: msg.userName,
    source: { kind: "slack", detail: `@${msg.userName} ${date}` },
    context: {
      mentioned,
      trigger: `slack · ${msg.userName} · #${msg.channelName}`,
      slack: { channel: msg.channel, channelName: msg.channelName, ts: msg.ts, threadTs: msg.threadTs ?? msg.ts, user: msg.user, userName: msg.userName },
    },
  });
  if (!proposal) return mentioned ? { kind: "reply", text: NOTHING_TO_ADD } : { kind: "ignore" };
  return { kind: "proposal", proposal, ...proposalBlocks(proposal) };
}

/** "skills/arbio-tiktok/SKILL.md" -> "tiktok". */
export function skillName(path: string): string {
  const dir = path.split("/")[1] ?? path;
  return dir.includes("-") ? dir.slice(dir.indexOf("-") + 1) : dir;
}

function brandNameOf(p: Proposal): string {
  return (p.context?.brandName as string | undefined) ?? p.brand;
}

/** Yes: applies the Proposal (Versions + Skills) and returns the "Live." reply. */
export async function decideYes(service: BrandService, brand: BrandId, proposalId: string, decidedBy: string): Promise<SlackReply> {
  const { proposal, written, regeneratedSkills } = await service.accept(brand, proposalId, { decidedBy });
  return decidedBlocks(proposal, liveText(proposal, written.filter((v) => regeneratedSkills.includes(v.path))));
}

export function liveText(proposal: Proposal, skills: { path: string; version: number }[]): string {
  const n = proposal.rules.length;
  const regen = skills.length ? ` Skills regenerated (${skills.map((s) => `${skillName(s.path)} v${s.version}`).join(", ")}).` : "";
  return `Live.${regen} Every agent connected to ${brandNameOf(proposal)} now follows ${n === 1 ? "this rule" : "these rules"}.`;
}

export async function decideNo(service: BrandService, brand: BrandId, proposalId: string, decidedBy: string): Promise<SlackReply> {
  const proposal = await service.reject(brand, proposalId, { decidedBy, reason: "No in Slack" });
  return decidedBlocks(proposal, `Not added. Rejected by ${decidedBy}; it stays in Change reviews.`);
}

/** Edit: the modal returns one text per Rule (empty = drop it) plus an optional new Rule. */
export async function decideEdit(
  service: BrandService,
  brand: BrandId,
  original: Proposal,
  texts: string[],
  decidedBy: string,
): Promise<SlackReply> {
  const fallbackPath = original.rules[0]?.path ?? original.changes[0]?.path;
  const originalReplaces = (original.context?.replaces ?? {}) as Record<string, string>;
  const replaces: Record<string, string> = {};
  const rules: Rule[] = [];
  texts.forEach((t, i) => {
    const text = t.trim();
    if (!text) return;
    const replaced = original.rules[i] && originalReplaces[original.rules[i].text];
    if (replaced) replaces[text] = replaced;
    rules.push({ text, path: original.rules[i]?.path ?? fallbackPath, sources: [original.source] });
  });
  if (rules.length === 0) return decideNo(service, brand, original.id, decidedBy);
  const { proposal, written, regeneratedSkills } = await service.accept(brand, original.id, {
    decidedBy,
    edits: { rules, summary: `${original.summary} (edited by ${decidedBy})`, replaces },
  });
  return decidedBlocks(proposal, liveText(proposal, written.filter((v) => regeneratedSkills.includes(v.path))));
}

/** Reply for a Proposal that was decided elsewhere (Change reviews tab). */
export function syncedReply(proposal: Proposal): SlackReply {
  const by = proposal.decidedBy ? ` by ${proposal.decidedBy}` : "";
  return decidedBlocks(
    proposal,
    proposal.status === "accepted"
      ? `Live (accepted${by} in Change reviews). Every agent connected to ${brandNameOf(proposal)} now follows ${proposal.rules.length === 1 ? "this rule" : "these rules"}.`
      : `Not added (rejected${by} in Change reviews).`,
  );
}
