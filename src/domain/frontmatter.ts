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
