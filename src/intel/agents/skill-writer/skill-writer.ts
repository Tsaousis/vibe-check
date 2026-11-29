import { createHash } from "node:crypto";
import type { BrandStore } from "@/intel/brand-store";
import type { Llm } from "@/intel/llm";
import { formatSourceTag, parseFile, serializeFile } from "@/intel/markdown";
import type { BrandId, FileVersion, Frontmatter, Proposal, SourceTag } from "@/intel/types";
import { PILLAR_LABELS } from "@/intel/agents/onboarding/compiler";
import { isAntiPattern, loadApprovedKnowledge, relevantToChannel, type ApprovedKnowledge, type SkillKnowledge } from "./knowledge";
import { CHANNELS, SKILL_WRITER_TASK, channelOfSkill, skillName, skillPath, type Channel } from "./skills";

export interface SkillWriterDeps {
  store: BrandStore;
  llm: Llm;
  now?: () => Date;
}

export interface SkillResult {
  channel: Channel;
  name: string;
  path: string;
  /** Version now current for the Skill. */
  version: number;
  /** False when the regenerated Skill was identical and no Version was written. */
  changed: boolean;
  content: string;
}

export interface ApplyResult {
  written: FileVersion[];
  skills: SkillResult[];
  /** Confirmation for Slack / Change reviews, e.g. "Live. Skills regenerated: arbio-tiktok". */
  message: string;
}

const CHANNEL_LABEL: Record<Channel, string> = { tiktok: "TikTok", linkedin: "LinkedIn", instagram: "Instagram" };

interface SkillDraft {
  description: string;
  steps: string[];
}

const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    description: { type: "string" },
    steps: { type: "array", items: { type: "string" } },
  },
  required: ["description", "steps"],
};

const SYSTEM = `You write Brand Skills in the open Agent Skills format for Vibe Check.
A Skill tells a Client agent how ONE Brand does ONE channel. The Client agent combines it with its own generic Creation skill (e.g. Remotion for video), which knows the format but not the Brand.
Use only the approved Brand knowledge given (five pillars: dna, strategy, identity, expression, activation). Never invent Rules, colours, fonts or claims.
Return JSON: "description" (one sentence: what the Skill is for and when to use it) and "steps" (ordered, concrete, channel-specific instructions).
End every step that comes from the knowledge with that item's source tags copied verbatim, e.g. [src: web:arbio.com/en].
Do not include a brand-police step; it is appended automatically.`;

/** Current Skill for a channel (for `get_skill(channel)`); null if not generated yet. */
export async function getSkill(store: BrandStore, brand: BrandId, channel: Channel) {
  return store.readFile(brand, skillPath(brand, channel));
}

const tags = (k: SkillKnowledge) =>
  k.sources
    .map((s) => {
      const i = s.indexOf(":");
      return formatSourceTag({ kind: s.slice(0, i) as SourceTag["kind"], detail: s.slice(i + 1) });
    })
    .join(" ");

function knowledgeLine(k: SkillKnowledge) {
  const value = k.value && !k.statement.toLowerCase().includes(k.value.toLowerCase()) ? ` \`${k.value}\`` : "";
  return `- ${k.statement}${value} ${tags(k)}`;
}

function section(title: string, items: SkillKnowledge[]) {
  if (!items.length) return "";
  const groups = [...new Set(items.map((k) => k.pillar))].map((p) =>
    [`### ${PILLAR_LABELS[p]}`, ...items.filter((k) => k.pillar === p).map(knowledgeLine)].join("\n"),
  );
  return [`## ${title}`, ...groups].join("\n\n");
}

function renderSkill(brand: BrandId, channel: Channel, brandName: string, knowledge: SkillKnowledge[], sha: string, draft: SkillDraft, updated: string) {
  const label = CHANNEL_LABEL[channel];
  const antiPatterns = knowledge.filter(isAntiPattern);
  const rules = knowledge.filter((k) => k.kind === "rule" && !isAntiPattern(k));

  const steps = draft.steps.map((s) => s.trim()).filter((s) => s && !/brand[_ -]?police/i.test(s));
  steps.push(
    `Before returning anything public, call \`brand_police\` with kind \`${channel}\` and the output. Apply every fix and check again until the Verdict is pass; if it is needs_human, hand it to a human instead of publishing.`,
  );

  const sections = [
    `# ${brandName} on ${label}`,
    `Brand Skill exported by Vibe Check from ${brandName}'s approved Brand knowledge; only what matters on ${label} is here. For anything else call \`get_brand_context\`. Combine it with your own ${label} Creation skill. Brand Rules win over your Creation skill.`,
    section("Rules (always win)", rules),
    section("Anti-patterns (never)", antiPatterns),
    section("Facts", knowledge.filter((k) => k.kind === "fact")),
    section("Examples", knowledge.filter((k) => k.kind === "example")),
    ["## Steps", ...steps.map((s, i) => `${i + 1}. ${s}`)].join("\n"),
  ].filter(Boolean);

  const confidence = knowledge.length
    ? Math.round((knowledge.reduce((a, k) => a + k.confidence, 0) / knowledge.length) * 100) / 100
    : 0.5;
  const frontmatter: Frontmatter = {
    name: skillName(brand, channel),
    description: draft.description.trim(),
    how_to_use: `Combine with your own ${label} Creation skill. Follow every step, then call brand_police before returning anything public.`,
    confidence,
    updated,
    generated_from: knowledge.map((k) => `${k.path}#${k.id}`).sort(),
    knowledge_sha: sha,
  };
  return serializeFile(frontmatter, `\n${sections.join("\n\n")}\n`);
}

function sameSkill(a: string, b: string) {
  const strip = (c: string) => {
    const { frontmatter, body } = parseFile(c);
    return JSON.stringify({ ...frontmatter, updated: undefined, body });
  };
  return strip(a) === strip(b);
}

/**
 * Generate one channel's Skill from the approved Brand knowledge relevant to it and write it as a
 * new Version if it changed. When that knowledge is unchanged since the current Version, the
 * model is not called and nothing is written.
 */
export async function writeSkill(
  deps: SkillWriterDeps,
  brand: BrandId,
  channel: Channel,
  opts: { source: string; author?: string; approved?: ApprovedKnowledge },
): Promise<SkillResult> {
  const { store, llm } = deps;
  const { brandName, knowledge: all } = opts.approved ?? (await loadApprovedKnowledge(store, brand));
  const knowledge = all.filter((k) => relevantToChannel(k, channel));
  const sha = createHash("sha256").update(JSON.stringify({ brandName, channel, knowledge })).digest("hex").slice(0, 16);
  const path = skillPath(brand, channel);
  const previous = await store.readFile(brand, path);
  const base = { channel, name: skillName(brand, channel), path };
  if (previous && parseFile(previous.content).frontmatter.knowledge_sha === sha) {
    return { ...base, version: previous.version, changed: false, content: previous.content };
  }

  const draft = await llm.json<SkillDraft>({
    task: SKILL_WRITER_TASK,
    tier: "flash",
    system: SYSTEM,
    schema: DRAFT_SCHEMA,
    parts: [
      {
        text: JSON.stringify({
          brand,
          brandName,
          channel,
          skill: skillName(brand, channel),
          knowledge: knowledge.map((k) => ({ pillar: k.pillar, topic: k.topic, kind: k.kind, statement: k.statement, value: k.value, sources: tags(k) })),
          previousSkill: previous?.content ?? null,
        }),
      },
    ],
  });

  const updated = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const content = renderSkill(brand, channel, brandName, knowledge, sha, draft, updated);
  if (previous && sameSkill(previous.content, content)) {
    return { ...base, version: previous.version, changed: false, content: previous.content };
  }
  const v = await store.writeFile({ brand, path, content, source: opts.source, author: opts.author ?? "skill-writer" });
  return { ...base, version: v.version, changed: true, content };
}

/** Regenerate the Brand's Skills (all channels by default) from its approved Brand knowledge. */
export async function regenerateSkills(
  deps: SkillWriterDeps,
  brand: BrandId,
  opts: { channels?: readonly Channel[]; source: string; author?: string },
): Promise<SkillResult[]> {
  const approved = await loadApprovedKnowledge(deps.store, brand);
  return Promise.all((opts.channels ?? CHANNELS).map((c) => writeSkill(deps, brand, c, { ...opts, approved })));
}

/**
 * Apply an accepted Proposal: write its changes as new Versions, then regenerate the affected Skills.
 * Affected Skills come from `proposal.affectedSkills`; if empty, every channel. A Skill the Proposal
 * edits directly is written as proposed and not regenerated.
 */
export async function applyAcceptedProposal(
  deps: SkillWriterDeps,
  proposal: Proposal,
  opts: { author?: string } = {},
): Promise<ApplyResult> {
  if (proposal.status !== "accepted") throw new Error(`Proposal ${proposal.id} is ${proposal.status}, not accepted`);
  const { store } = deps;
  const brand = proposal.brand;
  const source = `proposal:${proposal.id}`;
  const author = opts.author ?? "human";

  const written: FileVersion[] = [];
  for (const change of proposal.changes) {
    written.push(await store.writeFile({ brand, path: change.path, content: change.content, source, author }));
  }

  const edited = new Set(proposal.changes.map((c) => channelOfSkill(brand, c.path)).filter(Boolean));
  const named = proposal.affectedSkills.map((s) => channelOfSkill(brand, s)).filter((c): c is Channel => !!c);
  const channels = (named.length ? [...new Set(named)] : [...CHANNELS]).filter((c) => !edited.has(c));

  const skills = await regenerateSkills(deps, brand, { channels, source, author: "skill-writer" });
  const names = skills.map((s) => s.name);
  return {
    written,
    skills,
    message: names.length ? `Live. Skills regenerated: ${names.join(", ")}` : "Live.",
  };
}
