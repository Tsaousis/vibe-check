import { escapeTableCell, formatSourceTag, setFrontmatterField, type BrandId, type FilePath } from "@/domain";
import type { BrandStore } from "@/brand-store";
import {
  fetchNotionWorkspace,
  splitNotionTargets,
  type NotionFetch,
  type NotionNode,
  type NotionOptions,
  type NotionPage,
  type NotionWorkspace,
} from "@/connectors/notion";
import { replayAllNotionRecordings } from "@/connectors/notion-recording";
import { notionToken, useRecordedFixtures } from "@/lib/env";
import type { OnboardEvent } from "./types";

/**
 * Turns Notion pages (brand guidelines, tone pages, campaign databases) into Brand home Files.
 * Notion pages are the team's own written decisions, so no LLM is involved: list items and table
 * rows become Rules tagged `[src: notion:<page url>]` (Confidence high), paragraphs stay as context.
 * Each section is routed to a File by its heading, then its page or database title. Each File gets
 * one marked "From Notion" section that is replaced on re-import (new Version only on change).
 */

export const NOTION_AUTHOR = "notion-connector";
export const NOTION_SOURCE = "notion";
const START = "<!-- notion:start -->";
const END = "<!-- notion:end -->";
const FALLBACK: FilePath = "direction/notion.md";
const MAX_RULES_PER_FILE = 80;
const MAX_CONTEXT_CHARS = 600;

export interface NotionImportDeps {
  store: BrandStore;
  fetch?: NotionFetch;
}

/** First match wins, so specific topics come before the broad voice route. */
const ROUTES: [FilePath, RegExp][] = [
  ["direction/campaigns.md", /\b(campaigns?|launch(es)?|calendar|roadmap|seasons?|seasonal|drops?|briefs?)\b/i],
  ["identity/colors.md", /\b(colou?rs?|palette|swatch(es)?)\b/i],
  ["identity/typography.md", /\b(typography|typefaces?|fonts?|type scale)\b/i],
  ["identity/logo.md", /\b(logos?|wordmark|logomark|lockups?)\b/i],
  ["identity/imagery.md", /\b(imagery|photo(graphy|s)?|images?|illustrations?|art direction|visuals?|styling)\b/i],
  ["voice/values.md", /\b(values?|mission|vision|beliefs?|manifesto|purpose|principles?|story|who we are)\b/i],
  ["voice/tone.md", /\b(voice|tone|writing|copy(writing)?|wording|language|vocabulary|words|grammar|messaging|do'?s|don'?ts?|do|style guide)\b/i],
];

const TEMPLATES: Record<string, { title: string; howToUse: string }> = {
  "voice/tone.md": { title: "Tone of voice", howToUse: "Apply to every sentence the Brand publishes." },
  "voice/values.md": { title: "Values", howToUse: "Use to decide what the Brand would and wouldn't say; it explains the why behind the voice." },
  "identity/colors.md": { title: "Colours", howToUse: "Use only these colours, in the roles given. Never introduce new hues." },
  "identity/typography.md": { title: "Typography", howToUse: "Use these typefaces and rules for every text element in images, videos and slides." },
  "identity/logo.md": { title: "Logo", howToUse: "Use the logo Assets as-is and follow every usage Rule below." },
  "identity/imagery.md": { title: "Imagery", howToUse: "Follow these Rules for photos, illustrations and art direction." },
  "direction/campaigns.md": { title: "Campaigns", howToUse: "Use this to make content timely: what the Brand is launching and pushing, and the message of each campaign." },
  [FALLBACK]: { title: "From Notion", howToUse: "Team notes from Notion that fit no other File. Follow their Rules when they apply to the brief." },
};

const NEGATIVE_HEADING = /\b(don'?ts?|do not|never|avoid|no-?go|not us)\b/i;
const NEGATIVE_START = /^(don'?t|do not|never|no|avoid|stop|not)\b/i;

export function routeFor(...labels: (string | undefined)[]): FilePath | null {
  for (const label of labels) {
    if (!label) continue;
    const hit = ROUTES.find(([, re]) => re.test(label));
    if (hit) return hit[0];
  }
  return null;
}

function oneLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, " ").trim();
}

/** One block of output under a `### Page › Heading` subheading. */
interface Chunk {
  path: FilePath;
  page: NotionPage;
  heading: string;
  lines: string[];
  rules: number;
}

function tag(page: NotionPage): string {
  return formatSourceTag({ kind: "notion", detail: page.url });
}

function ruleText(text: string, negative: boolean): string {
  const t = oneLine(text).replace(/\s*\.?$/, "");
  if (!t) return "";
  return `${negative && !NEGATIVE_START.test(t.replace(/^[*_~`]+/, "")) ? "Don't: " : ""}${t}.`;
}

/** Splits a page at its headings and routes each section to a File. */
export function chunkPage(page: NotionPage): Chunk[] {
  const pageRoute = routeFor(page.title, page.database?.title) ?? FALLBACK;
  const chunks: Chunk[] = [];
  let current: Chunk | null = null;
  /** Heading stack: route and polarity inherit from the closest heading that sets them. */
  const stack: { level: number; text: string; route: FilePath | null; negative: boolean }[] = [];
  const route = () => [...stack].reverse().find((h) => h.route)?.route ?? pageRoute;
  const negative = () => stack.some((h) => h.negative);
  const heading = () => stack.map((h) => h.text).join(" › ");
  const chunk = (): Chunk => {
    if (!current || current.path !== route() || current.heading !== heading()) {
      current = { path: route(), page, heading: heading(), lines: [], rules: 0 };
      chunks.push(current);
    }
    return current;
  };

  if (page.database) {
    const props = page.properties.map((p) => `${p.name}: ${oneLine(p.value).replace(/\.$/, "")}`).join("; ");
    const c = chunk();
    c.lines.push(`- **${oneLine(page.title)}**${props ? `: ${props}` : ""}. ${tag(page)}`);
    c.rules++;
  }

  const walk = (nodes: NotionNode[], inherited: boolean) => {
    for (const n of nodes) {
      if (/^heading_[123]$/.test(n.type)) {
        const level = Number(n.type.slice(-1));
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        const text = oneLine(n.text).replace(/[*_~`]/g, "");
        stack.push({ level, text, route: routeFor(text), negative: NEGATIVE_HEADING.test(text) });
        walk(n.children, inherited);
        continue;
      }
      const neg = inherited || negative();
      if (n.type === "bulleted_list_item" || n.type === "numbered_list_item" || n.type === "to_do" || n.type === "toggle") {
        const text = ruleText(n.text, neg);
        if (text) {
          const c = chunk();
          c.lines.push(`- ${text} ${tag(page)}`);
          c.rules++;
        }
        walk(n.children, neg);
      } else if (n.type === "table") {
        const rows = n.children.filter((r) => r.cells?.some((x) => x.trim()));
        const head = n.header ? rows.shift()?.cells : undefined;
        for (const r of rows) {
          const [first, ...rest] = r.cells!.map((x) => oneLine(x));
          const detail = rest.map((v, i) => (v ? (head?.[i + 1] ? `${oneLine(head[i + 1])} ${v}` : v) : "")).filter(Boolean).join("; ");
          const c = chunk();
          c.lines.push(`- ${ruleText(detail ? `${first}: ${detail}` : first, neg)} ${tag(page)}`);
          c.rules++;
        }
      } else if (n.type === "paragraph" || n.type === "quote" || n.type === "callout") {
        const text = oneLine(n.text);
        if (text) chunk().lines.push(`${n.type === "paragraph" ? "" : "> "}${text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS)}…` : text}`);
        walk(n.children, neg);
      } else {
        walk(n.children, neg);
      }
    }
  };
  walk(page.nodes, false);
  return chunks.filter((c) => c.lines.length);
}

/** The marked "From Notion" section of each File, keyed by path. */
export function renderNotionSections(ws: NotionWorkspace): Map<FilePath, string> {
  const byPath = new Map<FilePath, Chunk[]>();
  for (const page of ws.pages) for (const c of chunkPage(page)) byPath.set(c.path, [...(byPath.get(c.path) ?? []), c]);
  const out = new Map<FilePath, string>();
  for (const [path, chunks] of byPath) {
    if (!chunks.some((c) => c.rules)) continue;
    const pages = [...new Map(chunks.map((c) => [c.page.id, c.page])).values()];
    const body: string[] = [];
    let rules = 0;
    let last = "";
    for (const c of chunks) {
      const title = `${c.page.database ? `${c.page.database.title} › ` : ""}${c.page.title}${c.heading ? ` › ${c.heading}` : ""}`;
      if (title !== last) body.push("", `### ${escapeTableCell(oneLine(title))}`, "");
      last = title;
      for (const line of c.lines) {
        const isRule = line.startsWith("- ");
        if (isRule && rules >= MAX_RULES_PER_FILE) continue;
        if (isRule) rules++;
        else if (body.at(-1) && body.at(-1) !== "") body.push("");
        body.push(line);
        if (!isRule) body.push("");
      }
    }
    const sources = pages.map((p) => `[${oneLine(p.title).replace(/[[\]]/g, "")}](${p.url})`).join(", ");
    out.set(
      path,
      [
        START,
        "## From Notion",
        "",
        `Imported from Notion: ${sources}. Notion pages are the team's own written guidance: Confidence high.`,
        ...body.reduce<string[]>((acc, l) => (l === "" && acc.at(-1) === "" ? acc : [...acc, l]), []),
        ...(body.at(-1) === "" ? [] : [""]),
        END,
      ].join("\n").replace(/\n\n+<!-- notion:end -->/, `\n${END}`),
    );
  }
  return out;
}

/** Replaces the marked Notion section, appends it, or creates the File around it. */
export function mergeNotionSection(existing: string | null, path: FilePath, sectionText: string, today = new Date().toISOString().slice(0, 10)): string {
  if (existing == null) {
    const t = TEMPLATES[path] ?? { title: path, howToUse: "Imported from Notion." };
    return `---\nhow_to_use: ${t.howToUse}\nconfidence: high\nupdated: ${today}\nsource: notion\n---\n\n# ${t.title}\n\n${sectionText}\n`;
  }
  const s = existing.indexOf(START);
  const e = existing.indexOf(END);
  const merged =
    s !== -1 && e > s ? existing.slice(0, s) + sectionText + existing.slice(e + END.length) : `${existing.replace(/\s+$/, "")}\n\n${sectionText}\n`;
  return merged === existing ? existing : setFrontmatterField(merged, "updated", today);
}

/** Writes the Notion pages into the Brand home as new Versions, streaming onboarding events. */
export async function* importNotionWorkspace(deps: NotionImportDeps, brand: BrandId, ws: NotionWorkspace, today?: string): AsyncGenerator<OnboardEvent> {
  const { store } = deps;
  for (const s of ws.skipped) yield { type: "log", message: `Notion: skipped ${s}`, source: NOTION_SOURCE };
  if (!ws.pages.length) {
    yield { type: "error", message: "Notion: no readable pages (check the URLs; with an internal connection token, share the pages with the connection)", source: NOTION_SOURCE };
    yield { type: "done", brand, files: [] };
    return;
  }
  const files: string[] = [];
  for (const [path, text] of renderNotionSections(ws)) {
    const current = await store.readFile(brand, path);
    const next = mergeNotionSection(current?.content ?? null, path, text, today);
    files.push(path);
    if (current?.content === next) {
      yield { type: "log", message: `Notion: ${path} unchanged`, source: NOTION_SOURCE };
      continue;
    }
    const v = await store.writeFile({ brand, path, content: next, source: NOTION_SOURCE, author: NOTION_AUTHOR });
    yield { type: "file", path, version: v.version };
  }
  yield { type: "done", brand, files };
}

/** Connector + import in one stream: what onboarding's Notion toggle and `npm run notion` run. */
export async function* onboardNotion(deps: NotionImportDeps, brand: BrandId, targets: string | string[], opts: NotionOptions = {}): AsyncGenerator<OnboardEvent> {
  const logs: string[] = [];
  let ws: NotionWorkspace;
  try {
    // Recorded mode without a token replays fixtures/recordings/notion/ (e.g. the synthetic Halden pages).
    const offline = !deps.fetch && !opts.fetch && !opts.token && !notionToken() && useRecordedFixtures();
    const fetch = deps.fetch ?? (offline ? await replayAllNotionRecordings() : undefined);
    ws = await fetchNotionWorkspace(splitNotionTargets(targets), { fetch, ...(offline ? { token: "recorded" } : {}), ...opts }, (m) => logs.push(m));
  } catch (e) {
    for (const message of logs) yield { type: "log", message, source: NOTION_SOURCE };
    yield { type: "error", message: (e as Error).message, source: NOTION_SOURCE };
    return;
  }
  for (const message of logs) yield { type: "log", message, source: NOTION_SOURCE };
  yield* importNotionWorkspace(deps, brand, ws);
}
