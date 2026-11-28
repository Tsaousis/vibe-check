import type { BrandStore } from "@/brand-store";
import {
  formatSourceTag,
  type BrandId,
  type FileChange,
  type FilePath,
  type Proposal,
  type Rule,
  type RuleSource,
} from "@/domain";
import { buildChanges, currentFiles } from "./propose";
import { recordProposal } from "./record";

export interface StudioFeedbackFrame {
  index: number;
  timestamp?: string;
  cardText?: string;
  caption?: string;
  visual: string;
}

export interface StudioFeedbackInput {
  action: "keep" | "never";
  pieceId: string;
  pieceTitle: string;
  channel: string;
  format?: "video" | "image" | "text";
  versionLabel: string;
  note?: string;
  summaryContext?: string;
  frames?: StudioFeedbackFrame[];
  postCopy?: string;
  author?: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function inferTargetPath(channel: string, note: string, existingPaths: Set<FilePath>): FilePath {
  const text = `${channel} ${note}`.toLowerCase();
  if (
    /\b(color|colour|hex|lime|palette|contrast|neon|gradient)\b/.test(text) &&
    existingPaths.has("identity/colors.md")
  ) {
    return "identity/colors.md";
  }
  if (
    /\b(font|type|typography|caption|headline|caps|case|serif)\b/.test(text) &&
    existingPaths.has("identity/typography.md")
  ) {
    return "identity/typography.md";
  }
  if (/\b(logo|wordmark)\b/.test(text) && existingPaths.has("identity/logo.md")) {
    return "identity/logo.md";
  }
  if (
    channel === "linkedin" ||
    channel === "text" ||
    /\b(tone|copy|word|phrase|voice|emoji|hashtag|hype|cta)\b/.test(text)
  ) {
    return existingPaths.has("voice/tone.md") ? "voice/tone.md" : "identity/imagery.md";
  }
  return "identity/imagery.md";
}

function inferAffectedSkills(
  brand: BrandId,
  channel: string,
  targetPath: FilePath,
  allPaths: FilePath[],
): FilePath[] {
  const skills = allPaths.filter((p) => /^skills\/[^/]+\/SKILL\.md$/.test(p));
  if (skills.length === 0) return [];
  const exact = skills.find(
    (s) =>
      s.toLowerCase().includes(`${brand}-${channel}`.toLowerCase()) ||
      s.toLowerCase().includes(channel.toLowerCase()),
  );
  if (
    targetPath.startsWith("identity/") &&
    (channel === "tiktok" || channel === "instagram" || channel === "video" || channel === "image")
  ) {
    const visual = skills.filter((s) => /tiktok|instagram|video|image/i.test(s));
    return visual.length > 0 ? visual : skills;
  }
  return exact ? [exact] : skills;
}

function formatImperativeRule(
  action: "keep" | "never",
  pieceTitle: string,
  channel: string,
  note?: string,
): string {
  const cleaned = note?.trim();
  if (cleaned) {
    const sentence = cleaned.endsWith(".") ? cleaned : `${cleaned}.`;
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  }
  if (action === "keep") {
    return `Reuse the pacing, framing and tone established in "${pieceTitle}" for ${channel} outputs.`;
  }
  return `Never repeat the off-brand visual or copy choices flagged in "${pieceTitle}" (${channel}).`;
}

/**
 * Turns a Studio "Keep this" or "Never this" reaction into a real pending Proposal in ClickHouse.
 * - "keep": proposes saving a new `exemplary/<slug>.md` File with frontmatter `how_to_use`,
 *   `confidence: high`, `[src: studio:<piece-id>]`, plus an optional Rule if a note was given.
 * - "never": proposes adding a sourced Rule (`[src: studio:<piece-id>]`) to the right Brand home File
 *   and regenerating affected Skills on acceptance.
 */
export async function createStudioFeedbackProposal(
  store: BrandStore,
  brand: BrandId,
  input: StudioFeedbackInput,
): Promise<Proposal> {
  const files = await currentFiles(store, brand);
  const allPaths = files.map((f) => f.path);
  const existingPaths = new Set(allPaths);
  const source: RuleSource = { kind: "studio", detail: input.pieceId };
  const sourceTag = formatSourceTag(source);
  const author = input.author?.trim() || "Head of Brand";
  const note = input.note?.trim();

  if (input.action === "keep") {
    const slug =
      slugify(`${input.channel}-${input.pieceId}-${input.versionLabel}`) ||
      `studio-${Date.now().toString(36)}`;
    const exemplaryPath: FilePath = `exemplary/${slug}.md`;
    const existingExemplary = await store.readFile(brand, exemplaryPath);
    const lines: string[] = [
      "---",
      `how_to_use: Approved ${brand} ${input.channel} output from Studio (${input.versionLabel}). Reuse its pacing, tone and visual restraint; don't undo choices that made it work.`,
      "confidence: high",
      `updated: ${today()}`,
      "---",
      "",
      `# Exemplary ${input.channel}: ${input.pieceTitle}`,
      "",
      `Approved by ${author} in Studio (${input.versionLabel}). ${sourceTag}`,
      "",
    ];

    if (input.frames && input.frames.length > 0) {
      lines.push("## Shots", "");
      for (const f of input.frames) {
        const card = f.cardText ? `, card "${f.cardText}"` : "";
        const cap = f.caption ? ` — ${f.caption}` : "";
        lines.push(`${f.index}. ${f.visual}${card}${cap}.`);
      }
      lines.push("");
    } else if (input.postCopy?.trim()) {
      lines.push("## Approved copy", "", input.postCopy.trim(), "");
    } else if (input.summaryContext?.trim()) {
      lines.push("## Output snapshot", "", input.summaryContext.trim(), "");
    }

    lines.push("## Why it works", "");
    if (note) {
      lines.push(`- ${note.endsWith(".") ? note : `${note}.`} ${sourceTag}`);
    } else {
      lines.push(
        `- Passed brand-police and marked "Keep this" in Studio (${input.versionLabel}). ${sourceTag}`,
      );
    }

    const changes: FileChange[] = [
      {
        path: exemplaryPath,
        content: lines.join("\n") + "\n",
        baseVersion: existingExemplary?.version,
      },
    ];

    const rules: Rule[] = [];
    let affectedSkills: FilePath[] = [];

    if (note) {
      const targetPath = inferTargetPath(input.channel, note, existingPaths);
      const ruleText = formatImperativeRule("keep", input.pieceTitle, input.channel, note);
      const rule: Rule = { text: ruleText, path: targetPath, sources: [source] };
      rules.push(rule);
      const ruleChanges = await buildChanges(store, brand, [rule]);
      changes.push(...ruleChanges);
      affectedSkills = inferAffectedSkills(brand, input.channel, targetPath, allPaths);
    }

    return recordProposal(store, {
      brand,
      trigger: "studio",
      summary: note
        ? `Save Exemplary work (${exemplaryPath}) and add Rule: ${note}`
        : `Save "${input.pieceTitle}" (${input.versionLabel}) as Exemplary work`,
      rules,
      changes,
      affectedSkills,
      conflictingExemplary: [],
      source,
      context: {
        action: "keep",
        pieceId: input.pieceId,
        pieceTitle: input.pieceTitle,
        versionLabel: input.versionLabel,
        channel: input.channel,
        note: note ?? "",
        author,
      },
    });
  }

  // action === "never"
  const targetPath = inferTargetPath(input.channel, note ?? "", existingPaths);
  const ruleText = formatImperativeRule("never", input.pieceTitle, input.channel, note);
  const rule: Rule = { text: ruleText, path: targetPath, sources: [source] };
  const changes = await buildChanges(store, brand, [rule]);
  const affectedSkills = inferAffectedSkills(brand, input.channel, targetPath, allPaths);

  return recordProposal(store, {
    brand,
    trigger: "studio",
    summary: `Never this (${input.pieceTitle} ${input.versionLabel}): ${ruleText}`,
    rules: [rule],
    changes,
    affectedSkills,
    conflictingExemplary: [],
    source,
    context: {
      action: "never",
      pieceId: input.pieceId,
      pieceTitle: input.pieceTitle,
      versionLabel: input.versionLabel,
      channel: input.channel,
      note: note ?? "",
      author,
    },
  });
}
