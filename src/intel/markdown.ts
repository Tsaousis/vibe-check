import matter from "gray-matter";
import type { Frontmatter, SourceKind, SourceTag } from "@/intel/types";

const SOURCE_KINDS: SourceKind[] = ["web", "css", "instagram", "linkedin", "tiktok", "brandbook", "slack", "ref", "human", "studio"];
const SRC_RE = /\[src:\s*([a-z]+):([^\]]*)\]/g;

export function parseFile(content: string): { frontmatter: Frontmatter; body: string } {
  try {
    const { data, content: body } = matter(content);
    return { frontmatter: data as Frontmatter, body };
  } catch {
    return parseLooseFrontmatter(content);
  }
}

/** Older Versions may hold unquoted values like `how_to_use: a: b`; read them as flat `key: value` lines instead of failing. */
function parseLooseFrontmatter(content: string): { frontmatter: Frontmatter; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(content);
  if (!m) return { frontmatter: {} as Frontmatter, body: content };
  const data: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0 && !/^\s/.test(line)) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { frontmatter: data as unknown as Frontmatter, body: m[2] };
}

export function serializeFile(frontmatter: Frontmatter, body: string): string {
  return matter.stringify(body.startsWith("\n") ? body : `\n${body}`, frontmatter);
}

export function formatSourceTag(tag: SourceTag): string {
  return `[src: ${tag.kind}:${tag.detail}]`;
}

export function parseSourceTags(text: string): SourceTag[] {
  return [...text.matchAll(SRC_RE)]
    .filter((m) => SOURCE_KINDS.includes(m[1] as SourceKind))
    .map((m) => ({ kind: m[1] as SourceKind, detail: m[2].trim() }));
}

export interface ParsedRule {
  text: string; // rule text without the source tag
  sources: SourceTag[];
  raw: string; // the full line
  line: number;
}

/** Rules are Markdown list items that end with one or more `[src: ...]` tags. */
export function extractRules(body: string): ParsedRule[] {
  return body.split("\n").flatMap((raw, i) => {
    const m = raw.match(/^\s*[-*]\s+(.*)$/);
    if (!m) return [];
    const sources = parseSourceTags(m[1]);
    if (!sources.length) return [];
    return [{ text: m[1].replace(SRC_RE, "").trim(), sources, raw, line: i + 1 }];
  });
}
