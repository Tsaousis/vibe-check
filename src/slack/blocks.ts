import type { Proposal } from "@/domain";

/** Slack Block Kit block (kept loose so this module doesn't depend on @slack/types). */
export type SlackBlock = Record<string, unknown>;

export const ACTIONS = { yes: "vibe_proposal_yes", edit: "vibe_proposal_edit", no: "vibe_proposal_no" } as const;
export const EDIT_VIEW = "vibe_proposal_edit_view";
export const MAX_EDIT_RULES = 8;

const mrkdwn = (text: string) => ({ type: "mrkdwn", text });

export function question(p: Proposal): string {
  const replaces = Object.keys((p.context?.replaces as Record<string, string> | undefined) ?? {}).length > 0;
  if (replaces) return "Agree with this update?";
  return p.rules.length === 1 ? "Add this rule?" : `Add these ${p.rules.length} rules?`;
}

function skillLabel(path: string): string {
  const dir = path.split("/")[1] ?? path;
  return dir.includes("-") ? dir.slice(dir.indexOf("-") + 1) : dir;
}

function bodyBlocks(p: Proposal): SlackBlock[] {
  const reasons = (p.context?.conflictReasons as Record<string, string> | undefined) ?? {};
  const blocks: SlackBlock[] = [
    { type: "section", text: mrkdwn(p.rules.map((r) => `• ${r.text}  \`${r.path ?? ""}\``).join("\n")) },
  ];
  const meta = [
    `*Files:* ${[...new Set(p.changes.map((c) => `\`${c.path}\``))].join(", ")}`,
    p.affectedSkills.length ? `*Skills to regenerate:* ${p.affectedSkills.map(skillLabel).join(", ")}` : "",
  ].filter(Boolean);
  blocks.push({ type: "context", elements: [mrkdwn(meta.join("   "))] });
  if (p.conflictingExemplary.length) {
    blocks.push({
      type: "section",
      text: mrkdwn(
        `:warning: *Exemplary work that now breaks ${p.rules.length === 1 ? "it" : "them"}:*\n` +
          p.conflictingExemplary.map((path) => `• \`${path}\`${reasons[path] ? `: ${reasons[path]}` : ""}`).join("\n"),
      ),
    });
  }
  return blocks;
}

export function proposalBlocks(p: Proposal): { text: string; blocks: SlackBlock[] } {
  const q = question(p);
  return {
    text: `${q} ${p.rules.map((r) => r.text).join(" / ")}`,
    blocks: [
      { type: "section", text: mrkdwn(`*${q}*`) },
      ...bodyBlocks(p),
      {
        type: "actions",
        block_id: `vibe_proposal:${p.id}`,
        elements: [
          { type: "button", action_id: ACTIONS.yes, style: "primary", text: { type: "plain_text", text: "Yes" }, value: p.id },
          { type: "button", action_id: ACTIONS.edit, text: { type: "plain_text", text: "Edit" }, value: p.id },
          { type: "button", action_id: ACTIONS.no, style: "danger", text: { type: "plain_text", text: "No" }, value: p.id },
        ],
      },
      { type: "context", elements: [mrkdwn(`Proposal \`${p.id.slice(0, 8)}\` · also in Change reviews · [src: ${p.source.kind}:${p.source.detail}]`)] },
    ],
  };
}

/** The proposal message after a decision: same body, buttons replaced by the outcome. */
export function decidedBlocks(p: Proposal, outcome: string): { text: string; blocks: SlackBlock[] } {
  return {
    text: outcome,
    blocks: [
      { type: "section", text: mrkdwn(`*${p.status === "rejected" ? "~" + question(p) + "~" : question(p)}*`) },
      ...bodyBlocks(p),
      { type: "section", text: mrkdwn(p.status === "accepted" ? `:white_check_mark: ${outcome}` : `:no_entry_sign: ${outcome}`) },
    ],
  };
}

/** Modal to adjust the Rules' text before applying. */
export function editModal(p: Proposal, privateMetadata: string): SlackBlock {
  const inputs = p.rules.slice(0, MAX_EDIT_RULES).map((r, i) => ({
    type: "input",
    block_id: `rule_${i}`,
    optional: true,
    label: { type: "plain_text", text: `Rule ${i + 1} (${r.path ?? ""})`.slice(0, 150) },
    element: { type: "plain_text_input", action_id: "text", multiline: true, initial_value: r.text },
    hint: { type: "plain_text", text: "Clear it to drop this rule." },
  }));
  return {
    type: "modal",
    callback_id: EDIT_VIEW,
    private_metadata: privateMetadata,
    title: { type: "plain_text", text: "Edit proposal" },
    submit: { type: "plain_text", text: "Apply" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      ...inputs,
      ...(p.rules.length > MAX_EDIT_RULES
        ? [{ type: "context", elements: [mrkdwn(`Rules ${MAX_EDIT_RULES + 1}-${p.rules.length} are applied unchanged.`)] }]
        : []),
      {
        type: "input",
        block_id: "rule_new",
        optional: true,
        label: { type: "plain_text", text: "Add another rule" },
        element: { type: "plain_text_input", action_id: "text", multiline: true },
      },
    ],
  };
}

/** Reads the edited Rule texts back from a submitted modal's state; Rules past MAX_EDIT_RULES keep their text. */
export function editedTexts(values: Record<string, Record<string, { value?: string | null }>>, originalTexts: string[]): string[] {
  const texts = originalTexts.map((t, i) => (i < MAX_EDIT_RULES ? (values[`rule_${i}`]?.text?.value ?? "") : t));
  const extra = values.rule_new?.text?.value?.trim();
  if (extra) texts.push(extra);
  return texts;
}
