import { SOURCE_KINDS, type Rule, type RuleSource, type SourceKind } from "./types";

/** Matches one `[src: kind:detail]` tag. */
const TAG_RE = /\[src:\s*([a-z]+):([^\]]*)\]/g;

export function isSourceKind(kind: string): kind is SourceKind {
  return (SOURCE_KINDS as readonly string[]).includes(kind);
}

export function formatSourceTag(source: RuleSource): string {
  return `[src: ${source.kind}:${source.detail}]`;
}

export function parseSourceTags(text: string): RuleSource[] {
  const out: RuleSource[] = [];
  for (const m of text.matchAll(TAG_RE)) {
    const kind = m[1];
    if (isSourceKind(kind)) out.push({ kind, detail: m[2].trim() });
  }
  return out;
}

export function stripSourceTags(text: string): string {
  return text.replace(TAG_RE, "").replace(/\s+$/g, "").trim();
}

/** Extracts every line carrying at least one source tag as a Rule. */
export function parseRules(content: string, path?: string): Rule[] {
  const rules: Rule[] = [];
  content.split("\n").forEach((raw, i) => {
    const sources = parseSourceTags(raw);
    if (sources.length === 0) return;
    const text = stripSourceTags(raw.replace(/^\s*(?:[-*+]|\d+\.)\s+/, ""));
    rules.push({ text, sources, path, line: i + 1 });
  });
  return rules;
}
