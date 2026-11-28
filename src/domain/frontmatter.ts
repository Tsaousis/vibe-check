import type { FileFrontmatter } from "./types";

/**
 * Minimal YAML frontmatter parser for flat `key: value` pairs (what Files use).
 * Returns the parsed frontmatter and the body after it.
 */
export function parseFrontmatter(content: string): { frontmatter: FileFrontmatter; body: string } {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { frontmatter: {}, body: content };
  const frontmatter: FileFrontmatter = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let value = kv[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    frontmatter[kv[1]] = value;
  }
  return { frontmatter, body: content.slice(m[0].length) };
}

/** Sets `key: value` inside the frontmatter only (never the body); no-op when there is no frontmatter or no such key. */
export function setFrontmatterField(content: string, key: string, value: string): string {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!m) return content;
  const re = new RegExp(`^(${key}:[ \\t]*).*$`, "m");
  if (!re.test(m[1])) return content;
  const head = m[0].replace(re, `$1${value}`);
  return head + content.slice(m[0].length);
}

/** Escapes text for one Markdown table cell (pipes and line breaks would break the row). */
export function escapeTableCell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}
