import type { BrandService } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import { formatSourceTag, parseRules, type BrandId, type PoliceContent, type PoliceKind, type PoliceResult, type Rule } from "@/domain";

/** What a @vibecheck mention asks for. Anything that isn't a question, a check or a "why" is taste to propose. */
export type Intent = "ask" | "validate" | "explain" | "propose";

export interface SlackFile {
  name: string;
  mimetype: string;
  url: string;
}

const VALIDATE_RE = /^(?:please\s+)?(?:check|validate|review|police|score|rate|vibe[- ]?check)\b|\b(?:is|does|would)\s+(?:this|it|that)\b[^?]*\bon[- ]?brand\b|\bon[- ]?brand\s*\?/i;
const EXPLAIN_RE = /^why\b|\bwhere\s+(?:does|did)\b.*\bcome\s+from\b|\bwhat(?:'s|\s+is)\s+the\s+(?:source|confidence)\b|\b(?:sources?|confidence)\s+(?:for|of|behind)\b|\bhow\s+(?:sure|confident)\b|^explain\b/i;
const ASK_RE = /\?\s*$|^(?:what|which|how|who|when|where)\b/i;

export function routeIntent(text: string, files: SlackFile[] = []): Intent {
  const t = text.trim();
  if (VALIDATE_RE.test(t) || (files.length > 0 && !t)) return "validate";
  if (EXPLAIN_RE.test(t)) return "explain";
  if (ASK_RE.test(t)) return "ask";
  return "propose";
}

const STOPWORDS = new Set(
  "a an and are as at be by can do does did for from have how i in is it its me my of on or our should that the their them they this to us was we what when where which who why will with would you your vibecheck brand rule rules source sources confidence explain behind come use using allowed".split(" "),
);

function terms(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}#]+/u).filter((t) => t.length > 1 && !STOPWORDS.has(t)))];
}

function overlap(rule: Rule, ts: string[]): number {
  const hay = rule.text.toLowerCase();
  return ts.filter((t) => hay.includes(t.replace(/s$/, ""))).length;
}

interface Found {
  rule: Rule;
  path: string;
  version: number;
  confidence?: string;
  updated?: string;
  author: string;
  source: string;
  score: number;
}

/** Rules in the current Brand home that best match the question, best first. */
async function findRules(store: BrandStore, brand: BrandId, question: string, limit: number): Promise<Found[]> {
  const ts = terms(question);
  if (ts.length === 0) return [];
  const hits = await store.search(brand, ts.join(" "), { limit: 5 });
  const found: Found[] = [];
  for (const [rank, hit] of hits.entries()) {
    const file = await store.readFile(brand, hit.path);
    if (!file) continue;
    for (const rule of parseRules(file.content, file.path)) {
      const score = overlap(rule, ts);
      if (score === 0) continue;
      found.push({
        rule,
        path: file.path,
        version: file.version,
        confidence: file.frontmatter.confidence,
        updated: typeof file.frontmatter.updated === "string" ? file.frontmatter.updated : undefined,
        author: file.author,
        source: file.source,
        score: score * 10 - rank,
      });
    }
  }
  return found.sort((a, b) => b.score - a.score).slice(0, limit);
}

const tags = (r: Rule) => r.sources.map(formatSourceTag).join(" ");

/** Table-row Rules ("| Arbio Lime | #DDF299 | Accent |") read as "Arbio Lime · #DDF299 · Accent". */
const ruleText = (r: Rule) =>
  r.text.startsWith("|") ? r.text.replace(/^\|\s*|\s*\|\s*$/g, "").split(/\s*\|\s*/).filter(Boolean).join(" · ") : r.text;

/** Approved Brand graph atoms first (per-atom Confidence); Rules in the current Files when the Brand isn't approved yet. */
async function approvedAtoms(service: BrandService, brand: BrandId, question: string, limit: number) {
  const ctx = await service.brandContext(brand, question, { limit, client: "slack" });
  return ctx.approved ? ctx.atoms : [];
}

const pct = (c: number) => `${Math.round(c * 100)}%`;

export async function answerQuestion(service: BrandService, store: BrandStore, brand: BrandId, question: string): Promise<string> {
  const atoms = await approvedAtoms(service, brand, question, 5);
  if (atoms.length) {
    const lines = atoms.map((a) => `• ${a.statement}${a.value ? ` (${a.value})` : ""} — \`${a.path}\` (${pct(a.confidence)} confidence) ${a.sources.map(formatSourceTag).join(" ")}`);
    return ["From the approved Brand:", ...lines].join("\n");
  }
  const found = await findRules(store, brand, question, 5);
  if (found.length === 0) {
    return "The Brand home doesn't say anything about that yet. If you know the answer, tell me as a rule (e.g. \"we never use neon\") and I'll propose it for Change review.";
  }
  const lines = found.map((f) => `• ${ruleText(f.rule)} — \`${f.path}\`${f.confidence ? ` (${f.confidence} confidence)` : ""} ${tags(f.rule)}`);
  return [`From the Brand home:`, ...lines].join("\n");
}

export async function explainRule(service: BrandService, store: BrandStore, brand: BrandId, question: string): Promise<string> {
  const [atom] = await approvedAtoms(service, brand, question, 1);
  if (atom) {
    return [
      `*${atom.kind === "rule" ? "Rule" : "Fact"}:* ${atom.statement}${atom.value ? ` (${atom.value})` : ""}`,
      `*File:* \`${atom.path}\` (${atom.pillar} · ${atom.topic})`,
      `*Sources (${atom.sources.length}):*`,
      ...atom.sources.map((s) => `• ${s.kind}: ${s.detail}`),
      `*Confidence:* ${pct(atom.confidence)}: how sure Vibe Check is that this is an intentional brand choice, not an accident. Stability: ${atom.stability}.`,
    ].join("\n");
  }
  const [best] = await findRules(store, brand, question, 1);
  if (!best) return "I couldn't find a Rule about that in the Brand home, so there's no Source or Confidence to explain.";
  const sources = best.rule.sources.map((s) => `• ${s.kind}: ${s.detail}`);
  return [
    `*Rule:* ${ruleText(best.rule)}`,
    `*File:* \`${best.path}\` v${best.version}${best.rule.line ? `, line ${best.rule.line}` : ""}`,
    `*Sources (${best.rule.sources.length}):*`,
    ...sources,
    `*Confidence:* ${best.confidence ?? "not set"} for the whole File${best.updated ? `, updated ${best.updated}` : ""}. It says how sure Vibe Check is that the File's Rules are intentional brand choices, not accidents.`,
    `*Last changed by:* ${best.author} (${best.source})`,
  ].join("\n");
}

function policeKindOf(text: string, fallback: PoliceKind): PoliceKind {
  const m = /\b(tiktok|linkedin|instagram)\b/i.exec(text);
  return m ? (m[1].toLowerCase() as PoliceKind) : fallback;
}

/** Strips the command word and Slack link markup, leaving the content to check. */
function contentText(text: string): string {
  return text
    .replace(/^(?:please\s+)?(?:check|validate|review|police|score|rate|vibe[- ]?check)\b(?:\s+(?:this|it|that))?(?:\s+(?:post|copy|caption|text|image|asset))?\s*(?:against the brand|for brand fit)?\s*[:\-–]?\s*/i, "")
    .replace(/\b(?:is|does|would)\s+(?:this|it|that)\b[^?]*\bon[- ]?brand\s*\??/i, "")
    .replace(/^```|```$/g, "")
    .replace(/^["“'](.*)["”']$/s, "$1")
    .trim();
}

export function formatVerdict(v: PoliceResult): string {
  const head = `*Verdict: ${v.verdict.replace("_", " ")}* (${v.score}/100)`;
  if (v.issues.length === 0) return `${head}\nNo Rule issues found.`;
  const issues = v.issues.map((i) => `• [${i.severity}] ${i.rule} — fix: ${i.fix} (\`${i.path}\` ${i.source})`);
  return [head, ...issues].join("\n");
}

export async function validateContent(
  service: BrandService,
  brand: BrandId,
  text: string,
  files: SlackFile[],
  download?: (url: string) => Promise<Uint8Array>,
): Promise<string> {
  const image = files.find((f) => f.mimetype.startsWith("image/"));
  const unsupported = files.find((f) => !f.mimetype.startsWith("image/"));
  let content: PoliceContent | null = null;
  let kind: PoliceKind = policeKindOf(text, "text");
  if (image && download) {
    const data = Buffer.from(await download(image.url)).toString("base64");
    content = { type: "image_base64", data, mimeType: image.mimetype };
    kind = policeKindOf(text, "image");
  } else {
    const body = contentText(text);
    const link = /<(https?:\/\/[^|>]+)(?:\|[^>]*)?>/.exec(body);
    if (link && body.replace(link[0], "").trim().length < 20) content = { type: "url", url: link[1] };
    else if (body) content = { type: "text", text: body.replace(/<(https?:\/\/[^|>]+)\|([^>]*)>/g, "$2").replace(/<(https?:\/\/[^>]+)>/g, "$1") };
  }
  if (!content) {
    return unsupported
      ? `I can check text, links and images from Slack, not ${unsupported.mimetype} files yet. Use brand_police over MCP for video.`
      : "Send what to check after the mention, e.g. `@vibecheck check: <your caption>`, or attach an image.";
  }
  return formatVerdict(await service.police(brand, kind, content, { client: "slack" }));
}
