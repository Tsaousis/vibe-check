const MAX_PATTERN_LENGTH = 200;
// Heuristics for catastrophic backtracking: a quantified group that itself contains a
// quantifier or an alternation, e.g. (a+)+, (\w*)*, (a|aa)+; and backreferences.
const NESTED_QUANTIFIER_RE = /\((?:[^()\\]|\\.)*(?:[+*}]|\|)(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d)/;
const BACKREFERENCE_RE = /\\[1-9]|\\k</;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiles a grep pattern from an untrusted caller. Patterns that are invalid, too long or
 * prone to catastrophic backtracking are matched as plain text instead.
 */
export function compileGrepPattern(pattern: string, ignoreCase = false): RegExp {
  const flags = ignoreCase ? "i" : "";
  const literal = () => new RegExp(escapeRegExp(pattern.slice(0, MAX_PATTERN_LENGTH)), flags);
  if (pattern.length > MAX_PATTERN_LENGTH || NESTED_QUANTIFIER_RE.test(pattern) || BACKREFERENCE_RE.test(pattern)) {
    return literal();
  }
  try {
    return new RegExp(pattern, flags);
  } catch {
    return literal();
  }
}
