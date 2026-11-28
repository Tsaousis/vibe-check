import type { PoliceIssue } from "@/lib/types";
import { cite, type TextCheck } from "./rules";

export interface TextUnit {
  text: string;
  /** Where the text was found, used in fixes: "post", "frame 2", "scene 1 caption". */
  where: string;
  /** Headlines and captions get the case check; long body text doesn't. */
  role: "post" | "caption";
}

const EMOJI = /\p{Extended_Pictographic}/u;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function termRegex(term: string): RegExp {
  const e = escape(term);
  return /^\w/.test(term) && /\w$/.test(term) ? new RegExp(`\\b${e}\\b`, "gi") : new RegExp(e, "g");
}

const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];

/** Title Case or ALL CAPS, allowing proper nouns and short acronyms. */
function caseProblem(line: string, style: "sentence" | "lower"): string | null {
  const ws = words(line).filter((w) => /\p{L}/u.test(w));
  if (!ws.length) return null;
  const caps = ws.filter((w) => w.length > 1 && w === w.toUpperCase() && /\p{Lu}/u.test(w));
  if (ws.length >= 2 && caps.length === ws.length) return "is in all caps";
  if (style === "lower") return /\p{Lu}/u.test(line) ? "has capital letters" : null;
  const rest = ws.slice(1).filter((w) => w.length >= 4);
  const capped = rest.filter((w) => /^\p{Lu}/u.test(w));
  if (rest.length >= 2 && capped.length / rest.length > 0.6) return "is in Title Case";
  return null;
}

function toSentenceCase(line: string): string {
  const lower = line.toLowerCase();
  return lower.replace(/\p{L}/u, (c) => c.toUpperCase());
}

/** First non-empty line of a post is its headline; every caption counts whole. */
function caseLines(u: TextUnit): string[] {
  if (u.role === "caption") return [u.text.trim()].filter(Boolean);
  const first = u.text.split("\n").find((l) => l.trim());
  return first ? [first.trim()] : [];
}

export function runTextChecks(checks: TextCheck[], units: TextUnit[]): PoliceIssue[] {
  const issues: PoliceIssue[] = [];
  for (const u of units) {
    const t = u.text;
    for (const c of checks) {
      switch (c.type) {
        case "banned": {
          const hits = t.match(termRegex(c.term));
          if (hits) issues.push(cite(c.rule, "hard", `Remove "${hits[0]}" from the ${u.where}; rephrase without it.`));
          break;
        }
        case "maxExclamations": {
          const n = (t.match(/!/g) ?? []).length;
          if (n > c.max)
            issues.push(
              cite(c.rule, "hard", `The ${u.where} has ${n} exclamation marks; use at most ${c.max}. End sentences with a full stop.`),
            );
          break;
        }
        case "case": {
          for (const line of caseLines(u)) {
            const p = caseProblem(line, c.style);
            if (p) {
              const fixed = c.style === "lower" ? line.toLowerCase() : toSentenceCase(line);
              issues.push(cite(c.rule, "hard", `"${line}" in the ${u.where} ${p}; write it as "${fixed}" (keep proper nouns capitalised).`));
            }
          }
          break;
        }
        case "maxLength": {
          if (u.role !== "post") break;
          const n = c.unit === "words" ? words(t).length : t.length;
          if (n > c.max) issues.push(cite(c.rule, "hard", `The ${u.where} is ${n} ${c.unit}; cut it to at most ${c.max}.`));
          break;
        }
        case "maxHashtags": {
          const n = (t.match(/(^|\s)#\w+/g) ?? []).length;
          if (n > c.max) issues.push(cite(c.rule, "hard", `The ${u.where} has ${n} hashtags; keep at most ${c.max}.`));
          break;
        }
        case "noEmoji": {
          const m = t.match(EMOJI);
          if (m) issues.push(cite(c.rule, "hard", `Remove the emoji "${m[0]}" from the ${u.where}.`));
          break;
        }
      }
    }
  }
  return issues;
}
