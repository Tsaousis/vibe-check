import {
  formatSourceTag,
  parseSourceTags,
  stripSourceTags,
  type BrandId,
  type FileChange,
  type FilePath,
  type Proposal,
  type ProposalTrigger,
  type Rule,
  type RuleSource,
} from "@/domain";
import { normalizePath, type BrandStore } from "@/brand-store";
import { recordProposal } from "./index";
import type { ProposeInput } from "./types";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Infers a sensible target File when the caller did not specify `context.path`. */
function inferTargetPath(text: string): FilePath {
  const lower = text.toLowerCase();
  if (/\b(color|colour|hex|#[0-9a-f]{3,6}|palette|accent|background)\b/.test(lower)) return "identity/colors.md";
  if (/\b(font|typeface|typography|serif|sans|heading|headline)\b/.test(lower)) return "identity/typography.md";
  if (/\b(logo|wordmark|mark|lockup)\b/.test(lower)) return "identity/logo.md";
  if (/\b(photo|image|imagery|face|faces|alcohol|shot|lighting|visual|visuals)\b/.test(lower)) return "identity/imagery.md";
  if (/\b(motion|video|pacing|cut|transition|hook|tiktok|reel)\b/.test(lower)) return "identity/motion.md";
  if (/\b(campaign|launch|focus|quarter|direction|pushing)\b/.test(lower)) return "direction/now.md";
  return "voice/tone.md";
}

function titleFromPath(path: FilePath): string {
  const base = path.split("/").pop()?.replace(/\.md$/i, "") ?? path;
  return base
    .split(/[-_]/g)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** Parses one or more Rule statements from input text, attaching `fallbackSource` when no tag is present. */
export function extractProposedRules(text: string, fallbackSource: RuleSource, path: FilePath): Rule[] {
  const rawLines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const rules: Rule[] = [];
  for (const raw of rawLines) {
    if (raw.startsWith("#") || raw === "---") continue;
    const cleaned = raw.replace(/^(?:[-*+]|\d+\.)\s+/, "").trim();
    if (!cleaned) continue;
    const parsedSources = parseSourceTags(cleaned);
    const sources = parsedSources.length > 0 ? parsedSources : [fallbackSource];
    const ruleText = stripSourceTags(cleaned);
    if (!ruleText) continue;
    rules.push({ text: ruleText, sources, path });
  }
  return rules;
}

function formatRuleBullet(rule: Rule): string {
  const tags = rule.sources.map(formatSourceTag).join(" ");
  return `- ${rule.text}${tags ? ` ${tags}` : ""}`;
}

/** Inserts new Rule bullets into an existing File (or scaffolds a new one). */
export function buildProposedFileContent(
  existingContent: string | null,
  path: FilePath,
  rules: Rule[],
  rawText: string,
): string {
  const trimmedRaw = rawText.trimStart();
  if (trimmedRaw.startsWith("---\n") || trimmedRaw.startsWith("---\r\n")) {
    return rawText.replace(/\r\n/g, "\n");
  }

  const bullets = rules.map(formatRuleBullet);
  const today = todayIso();

  if (!existingContent) {
    const title = titleFromPath(path);
    return [
      "---",
      `how_to_use: Follow these ${title.toLowerCase()} Rules before publishing anything for this Brand.`,
      "confidence: medium",
      `updated: ${today}`,
      "---",
      "",
      `# ${title}`,
      "",
      "## Rules",
      "",
      ...bullets,
      "",
    ].join("\n");
  }

  let next = existingContent.replace(/\r\n/g, "\n");
  // Update frontmatter `updated:` date if present.
  next = next.replace(/^(---[\s\S]*?\nupdated:\s*)([^\n]+)(\n[\s\S]*?---)/, `$1${today}$3`);

  if (bullets.length === 0) return next;

  const lines = next.split("\n");
  const rulesHeaderIdx = lines.findIndex((l) => /^##\s+Rules\s*$/i.test(l.trim()));

  if (rulesHeaderIdx >= 0) {
    // Insert right before the next `## ` section, or at the end of the file.
    let insertIdx = lines.length;
    for (let i = rulesHeaderIdx + 1; i < lines.length; i++) {
      if (/^##\s+/.test(lines[i])) {
        insertIdx = i;
        break;
      }
    }
    // Trim trailing blank lines immediately before insertIdx so bullets stay grouped.
    while (insertIdx > rulesHeaderIdx + 1 && lines[insertIdx - 1].trim() === "") {
      insertIdx--;
    }
    lines.splice(insertIdx, 0, ...bullets);
    return lines.join("\n").replace(/\n*$/, "\n");
  }

  return `${next.trimEnd()}\n\n## Rules\n\n${bullets.join("\n")}\n`;
}

/** Rebuilds FileChanges when a human edits Rule text in Change reviews without editing raw File content directly. */
export function applyRuleEditsToChanges(pending: Proposal, editedRules: Rule[]): FileChange[] {
  return pending.changes.map((change) => {
    let content = change.content;
    pending.rules.forEach((oldRule, idx) => {
      const nextRule = editedRules[idx];
      if (!nextRule || nextRule.text === oldRule.text) return;
      if (oldRule.path && oldRule.path !== change.path) return;
      const oldBullet = formatRuleBullet(oldRule);
      const nextBullet = formatRuleBullet({
        ...oldRule,
        text: nextRule.text,
        sources: nextRule.sources?.length ? nextRule.sources : oldRule.sources,
      });
      if (content.includes(oldBullet)) {
        content = content.replace(oldBullet, nextBullet);
      } else if (content.includes(oldRule.text)) {
        content = content.replace(oldRule.text, nextRule.text);
      }
    });
    return { ...change, content };
  });
}

/**
 * Turns a trigger + input into a pending Proposal recorded in `proposal_events`.
 * Never mutates Brand home Files directly; a human must accept the Proposal.
 */
export async function proposeChange(
  store: BrandStore,
  brand: BrandId,
  trigger: ProposalTrigger,
  input: ProposeInput,
): Promise<Proposal> {
  const ctx = input.context ?? {};
  const rawPath = typeof ctx.path === "string" && ctx.path.trim() ? ctx.path.trim() : inferTargetPath(input.text);
  const targetPath = normalizePath(rawPath);

  const existing = await store.readFile(brand, targetPath);
  const rules = extractProposedRules(input.text, input.source, targetPath);
  const explicitContent = typeof ctx.content === "string" ? ctx.content : null;
  const nextContent = explicitContent ?? buildProposedFileContent(existing?.content ?? null, targetPath, rules, input.text);

  const changes: FileChange[] = [
    {
      path: targetPath,
      content: nextContent,
      baseVersion: existing?.version,
    },
  ];

  // Determine affected Skills when core Brand Rules change.
  let affectedSkills: FilePath[] = [];
  if (Array.isArray(ctx.affectedSkills)) {
    affectedSkills = ctx.affectedSkills.filter((s): s is string => typeof s === "string");
  } else if (/^(identity|voice|direction)\//.test(targetPath)) {
    const skillFiles = await store.listFiles(brand, { prefix: "skills/" });
    affectedSkills = skillFiles.filter((f) => f.path.endsWith("/SKILL.md")).map((f) => f.path);
  }

  const conflictingExemplary = Array.isArray(ctx.conflictingExemplary)
    ? ctx.conflictingExemplary.filter((s): s is string => typeof s === "string")
    : [];

  const summary =
    typeof ctx.summary === "string" && ctx.summary.trim()
      ? ctx.summary.trim()
      : rules.length === 1
        ? `Add rule: ${rules[0].text}`
        : rules.length > 1
          ? `Add ${rules.length} rules to ${targetPath}`
          : `Update ${targetPath}`;

  return recordProposal(store, {
    brand,
    trigger,
    summary,
    rules,
    changes,
    affectedSkills,
    conflictingExemplary,
    source: input.source,
  });
}
