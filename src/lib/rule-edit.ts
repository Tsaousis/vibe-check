const BULLET = /^\s*(?:[-*+]|\d+\.)\s+/;

/**
 * Replaces a Rule's text in a File. Only Rule bullets below the frontmatter are touched,
 * the first bullet starting with the Rule wins over one merely containing it, and the
 * replacement is literal (no `$&`/`$1` patterns).
 */
export function replaceRuleText(content: string, oldText: string, newText: string): string {
  if (!oldText || oldText === newText) return content;
  const lines = content.split("\n");
  let body = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (end > 0) body = end + 1;
  }
  const bullets = lines.map((l, i) => i).filter((i) => i >= body && BULLET.test(lines[i]));
  const i =
    bullets.find((idx) => lines[idx].replace(BULLET, "").startsWith(oldText)) ??
    bullets.find((idx) => lines[idx].includes(oldText));
  if (i === undefined) return content;
  const at = lines[i].indexOf(oldText);
  lines[i] = lines[i].slice(0, at) + newText + lines[i].slice(at + oldText.length);
  return lines.join("\n");
}
