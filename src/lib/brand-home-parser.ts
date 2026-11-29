import {
  parseFrontmatter,
  parseSourceTags,
  stripSourceTags,
  type AssetMeta,
  type Confidence,
  type FileFrontmatter,
  type RuleSource,
  type SourceKind,
} from "@/domain";

export type BrandFileKind = "readme" | "colors" | "typography" | "logo" | "imagery" | "generic";

export interface ParsedRuleItem {
  text: string;
  sources: RuleSource[];
  confidence: Confidence;
  conflict?: BrandConflict;
  line?: number;
}

export interface BrandConflict {
  id: string;
  title: string;
  description: string;
  sources: RuleSource[];
  options: string[];
  line?: number;
}

export interface ColorSwatch {
  name: string;
  hex: string;
  use: string;
  group?: string;
  sharePercent: number;
  shareExplicit: boolean;
  sources: RuleSource[];
  confidence: Confidence;
  isLight: boolean;
}

export interface ParsedColorsFile {
  title: string;
  swatches: ColorSwatch[];
  hasExplicitShares: boolean;
  rules: ParsedRuleItem[];
  remainingBlocks: MarkdownBlock[];
  conflicts: BrandConflict[];
}

export type TypeClassification = "display" | "serif" | "sans" | "mono";

export interface TypeRole {
  role: string;
  fontFamily: string;
  cssFamily?: string;
  classification: TypeClassification;
  notes: string;
  sources: RuleSource[];
  confidence: Confidence;
}

export interface ParsedTypographyFile {
  title: string;
  roles: TypeRole[];
  sampleQuotes: string[];
  rules: ParsedRuleItem[];
  remainingBlocks: MarkdownBlock[];
  conflicts: BrandConflict[];
}

export interface LogoAssetItem {
  alt: string;
  rawPath: string;
  url: string;
  defaultSurface: "light" | "dark";
  meta?: AssetMeta;
}

export interface ParsedLogoFile {
  title: string;
  assets: LogoAssetItem[];
  rules: ParsedRuleItem[];
  remainingBlocks: MarkdownBlock[];
  conflicts: BrandConflict[];
}

export interface ImageryAssetItem {
  caption: string;
  rawPath: string;
  url: string;
  meta?: AssetMeta;
}

export interface ParsedImageryFile {
  title: string;
  assets: ImageryAssetItem[];
  rules: ParsedRuleItem[];
  remainingBlocks: MarkdownBlock[];
  conflicts: BrandConflict[];
}

export interface ReadmeNavCard {
  label: string;
  description: string;
  primaryPath?: string;
  matchedPaths: string[];
  rawRefs: string[];
}

export interface ParsedReadmeFile {
  title: string;
  intro: string;
  introSources: RuleSource[];
  introConfidence: Confidence;
  oneLiner?: string;
  oneLinerSources: RuleSource[];
  oneLinerConfidence: Confidence;
  whereToLook: ReadmeNavCard[];
  always: ParsedRuleItem[];
  extraBlocks: MarkdownBlock[];
  conflicts: BrandConflict[];
}

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; text: string; sources: RuleSource[]; confidence: Confidence }
  | { type: "blockquote"; text: string; sources: RuleSource[]; confidence: Confidence }
  | { type: "list"; ordered: boolean; items: ParsedRuleItem[] }
  | { type: "table"; headers: string[]; rows: { cells: string[]; sources: RuleSource[]; confidence: Confidence }[] }
  | { type: "code"; language: string; code: string }
  | { type: "image"; alt: string; rawPath: string }
  | { type: "hr" };

const INLINE_CONFIDENCE_RE = /\[confidence:\s*(high|medium|low)\]/i;
const INLINE_CONFLICT_RE = /\[conflict:\s*([^\]]+)\]/gi;
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const FENCE_OPEN_RE = /^```\s*([A-Za-z0-9_-]*)(?:\s+[^`]*)?$/;
const CONFLICTS_HEADING_RE = /^(?:open |unresolved )?conflicts?$/;
const HEX_RE = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/;
const PERCENT_RE = /\b(\d{1,3}(?:\.\d+)?)\s*%/;

const HIGH_CONFIDENCE_SOURCES = new Set<SourceKind>(["brandbook", "human", "css", "figma", "notion", "slack"]);
const SOCIAL_SOURCES = new Set<SourceKind>(["instagram", "tiktok", "linkedin"]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg"]);

export function detectFileKind(filePath: string): BrandFileKind {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;
  if (base === "readme.md") return "readme";
  if (base === "colors.md" || base === "colours.md") return "colors";
  if (base === "typography.md") return "typography";
  if (base === "logo.md" || base === "logos.md") return "logo";
  if (base === "imagery.md") return "imagery";
  return "generic";
}

export function resolveAssetUrl(brand: string, rawPath: string): string {
  const trimmed = rawPath.trim();
  if (/^https?:/i.test(trimmed)) return trimmed;
  let cleaned = trimmed.replace(/^\.\/+/, "").replace(/^\/+/, "");
  if (cleaned.startsWith("assets/")) {
    cleaned = cleaned.slice("assets/".length);
  }
  const encodedPath = cleaned
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/api/brands/${encodeURIComponent(brand)}/assets/${encodedPath}`;
}

export function normalizeHex(raw: string): string | null {
  const m = raw.match(HEX_RE);
  if (!m) return null;
  const digits = m[1].toUpperCase();
  if (digits.length === 3) {
    return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`;
  }
  return `#${digits}`;
}

export function isLightColor(hex: string): boolean {
  const normalized = normalizeHex(hex);
  if (!normalized) return false;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  // Relative luminance heuristic (sRGB YIQ)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 186;
}

export function normalizeConfidence(raw: unknown): Confidence | undefined {
  if (raw === "high" || raw === "medium" || raw === "low") return raw;
  return undefined;
}

export function extractInlineConfidence(text: string): { text: string; confidence?: Confidence } {
  const match = text.match(INLINE_CONFIDENCE_RE);
  if (!match) return { text };
  const confidence = match[1].toLowerCase() as Confidence;
  return {
    text: text.replace(INLINE_CONFIDENCE_RE, "").replace(/\s{2,}/g, " ").trim(),
    confidence,
  };
}

export function stripConflictTags(text: string): string {
  return text.replace(INLINE_CONFLICT_RE, "").replace(/\s{2,}/g, " ").trim();
}

export function inferRuleConfidence(sources: RuleSource[], fileConfidence?: Confidence): Confidence {
  if (sources.length === 0) return fileConfidence ?? "medium";
  if (sources.some((s) => HIGH_CONFIDENCE_SOURCES.has(s.kind))) return "high";
  if (sources.length >= 2) return "high";
  if (sources.every((s) => SOCIAL_SOURCES.has(s.kind))) {
    return fileConfidence === "low" ? "low" : "medium";
  }
  return fileConfidence ?? "medium";
}

export function formatSourceLabel(source: RuleSource): { label: string; href?: string; full: string } {
  const detail = source.detail.trim();
  const full = `${source.kind}:${detail}`;
  if (!detail) return { label: source.kind, full };

  if (/^https?:\/\//i.test(detail)) {
    try {
      const url = new URL(detail);
      const host = url.hostname.replace(/^www\./, "");
      const pathname = url.pathname.replace(/\/$/, "");
      if (source.kind === "css") {
        const filename = pathname.split("/").pop();
        return { label: filename || host, href: detail, full };
      }
      const shortPath = pathname.length > 26 ? `${pathname.slice(0, 23)}…` : pathname;
      return { label: `${host}${shortPath}`, href: detail, full };
    } catch {
      return { label: detail, href: detail, full };
    }
  }

  if (source.kind === "brandbook" && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(detail)) {
    return {
      label: detail.length > 32 ? `${detail.slice(0, 29)}…` : detail,
      href: `https://${detail}`,
      full,
    };
  }

  return {
    label: detail.length > 32 ? `${detail.slice(0, 29)}…` : detail,
    full,
  };
}

function splitConflictOptions(raw: string): string[] {
  const cleaned = stripSourceTags(raw).trim();
  const vsParts = cleaned.split(/\s+(?:vs\.?|versus)\s+/i).map((p) => p.trim()).filter(Boolean);
  if (vsParts.length >= 2) return vsParts.slice(0, 3);
  const orParts = cleaned.split(/\s+—\s+|\s+\|\s+/).map((p) => p.trim()).filter(Boolean);
  if (orParts.length >= 2) return orParts.slice(0, 3);
  return ["Keep existing Rule", "Accept competing Source"];
}

function cleanRuleLine(rawLine: string, fileConfidence?: Confidence, lineNumber?: number): ParsedRuleItem {
  const sources = parseSourceTags(rawLine);
  const inlineConflicts: string[] = [];
  for (const m of rawLine.matchAll(INLINE_CONFLICT_RE)) {
    inlineConflicts.push(m[1].trim());
  }
  const withoutBullet = rawLine.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "");
  const withoutTags = stripSourceTags(withoutBullet);
  const { text: withoutConf, confidence: explicitConfidence } = extractInlineConfidence(withoutTags);
  const text = stripConflictTags(withoutConf);
  const confidence = explicitConfidence ?? inferRuleConfidence(sources, fileConfidence);

  const conflict: BrandConflict | undefined =
    inlineConflicts.length > 0
      ? {
          id: `inline-${lineNumber ?? 0}-${inlineConflicts[0].slice(0, 24)}`,
          title: "Source conflict",
          description: inlineConflicts.join("; "),
          sources,
          options: splitConflictOptions(inlineConflicts[0]),
          line: lineNumber,
        }
      : undefined;

  return { text, sources, confidence, conflict, line: lineNumber };
}

export function extractConflicts(body: string, frontmatter: FileFrontmatter): BrandConflict[] {
  const conflicts: BrandConflict[] = [];
  const seen = new Set<string>();

  const pushUnique = (c: BrandConflict) => {
    const key = c.description.toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    conflicts.push(c);
  };

  // 1. Frontmatter conflicts
  const fmConflicts = frontmatter.conflicts;
  if (typeof fmConflicts === "string" && fmConflicts.trim()) {
    const parts = fmConflicts
      .split(/\s*[;|]\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    parts.forEach((part, idx) => {
      pushUnique({
        id: `fm-conflict-${idx}`,
        title: "Unresolved conflict",
        description: stripSourceTags(part),
        sources: parseSourceTags(part),
        options: splitConflictOptions(part),
      });
    });
  }

  // 2. Inline [conflict: ...] markers & ## Conflicts section
  const lines = body.split(/\r?\n/);
  let inConflictsSection = false;
  let conflictsHeadingLevel = 0;
  let inFence = false;

  lines.forEach((line, idx) => {
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim().toLowerCase();
      if (CONFLICTS_HEADING_RE.test(headingText)) {
        inConflictsSection = true;
        conflictsHeadingLevel = level;
        return;
      }
      if (inConflictsSection && level <= conflictsHeadingLevel) {
        inConflictsSection = false;
      }
    }

    let inlineIdx = 0;
    for (const m of line.matchAll(INLINE_CONFLICT_RE)) {
      const detail = m[1].trim();
      const lineSources = parseSourceTags(line);
      inlineIdx++;
      pushUnique({
        id: `inline-conflict-${idx + 1}-${inlineIdx}`,
        title: "Source conflict",
        description: stripSourceTags(detail),
        sources: lineSources.length > 0 ? lineSources : parseSourceTags(detail),
        options: splitConflictOptions(detail),
        line: idx + 1,
      });
    }

    if (inConflictsSection) {
      const trimmed = line.trim();
      if (!trimmed) return;
      const bulletMatch = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.+)$/);
      const rawText = bulletMatch ? bulletMatch[1] : trimmed;
      const sources = parseSourceTags(rawText);
      const cleaned = stripConflictTags(stripSourceTags(rawText));
      if (!cleaned) return;
      const colonIdx = cleaned.indexOf(":");
      const hasShortTitle = colonIdx > 0 && colonIdx < 48;
      pushUnique({
        id: `section-conflict-${idx + 1}`,
        title: hasShortTitle ? cleaned.slice(0, colonIdx).replace(/\*\*/g, "").trim() : "Source conflict",
        description: hasShortTitle ? cleaned.slice(colonIdx + 1).trim() : cleaned,
        sources,
        options: splitConflictOptions(cleaned),
        line: idx + 1,
      });
    }
  });

  return conflicts;
}

function stripConflictsSection(body: string): string {
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  let skipping = false;
  let skipLevel = 0;
  let inFence = false;

  for (const line of lines) {
    if (line.trim().startsWith("```")) inFence = !inFence;
    const headingMatch = inFence ? null : line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim().toLowerCase();
      if (CONFLICTS_HEADING_RE.test(headingText)) {
        skipping = true;
        skipLevel = level;
        continue;
      }
      if (skipping && level <= skipLevel) {
        skipping = false;
      }
    }
    if (!skipping) out.push(line);
  }
  return out.join("\n");
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseMarkdownBlocks(body: string, fileConfidence?: Confidence): MarkdownBlock[] {
  const cleanedBody = stripConflictsSection(body);
  const lines = cleanedBody.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const language = fenceMatch[1] || "text";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    // Standalone image
    const imgMatch = trimmed.match(IMAGE_LINE_RE);
    if (imgMatch) {
      blocks.push({ type: "image", alt: imgMatch[1].trim(), rawPath: imgMatch[2].trim() });
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: { cells: string[]; sources: RuleSource[]; confidence: Confidence }[] = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        const rawRow = lines[i];
        const rowSources = parseSourceTags(rawRow);
        const cells = parseTableRow(rawRow).map((c) => stripConflictTags(stripSourceTags(c)));
        rows.push({
          cells,
          sources: rowSources,
          confidence: inferRuleConfidence(rowSources, fileConfidence),
        });
        i++;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const joined = quoteLines.join(" ");
      const parsed = cleanRuleLine(joined, fileConfidence, i);
      blocks.push({ type: "blockquote", text: parsed.text, sources: parsed.sources, confidence: parsed.confidence });
      continue;
    }

    // Unordered or ordered list
    const unorderedMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (unorderedMatch || orderedMatch) {
      const ordered = Boolean(orderedMatch);
      const items: ParsedRuleItem[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = ordered ? cur.match(/^\d+\.\s+(.+)$/) : cur.match(/^[-*+]\s+(.+)$/);
        if (!m) break;
        items.push(cleanRuleLine(cur, fileConfidence, i + 1));
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph: the current line matched no other block, so always consume it,
    // then collect following plain text lines until another block starts.
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        HEADING_RE.test(cur) ||
        FENCE_OPEN_RE.test(cur) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith(">") ||
        IMAGE_LINE_RE.test(cur) ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        (cur.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const joined = paraLines.join(" ");
    const parsed = cleanRuleLine(joined, fileConfidence, i);
    blocks.push({ type: "paragraph", text: parsed.text, sources: parsed.sources, confidence: parsed.confidence });
  }

  return blocks;
}

function isRulesHeading(text: string): boolean {
  return text.trim().toLowerCase() === "rules";
}

function inferSwatchWeight(name: string, use: string, index: number): number {
  const hay = `${name} ${use}`.toLowerCase();
  if (/(white|offwhite|background|surface|neutral|night|black|tan)/.test(hay)) return 18;
  if (/(primary|hero|brand|blue)/.test(hay)) return 12;
  if (/(accent|lime|orange|purple|green|highlight|cta)/.test(hay)) return 6;
  return Math.max(5, 14 - index);
}

export function parseColorsFile(
  body: string,
  frontmatter: FileFrontmatter = {},
): ParsedColorsFile {
  const fileConfidence = normalizeConfidence(frontmatter.confidence);
  const conflicts = extractConflicts(body, frontmatter);
  const blocks = parseMarkdownBlocks(body, fileConfidence);

  let title = "Colours";
  const swatchesRaw: Omit<ColorSwatch, "sharePercent">[] = [];
  const rawExplicitShares: (number | null)[] = [];
  const remainingBlocks: MarkdownBlock[] = [];
  const rules: ParsedRuleItem[] = [];
  let inRulesSection = false;
  let consumedFirstTable = false;

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 1 && title === "Colours") {
      title = block.text;
      continue;
    }

    if (block.type === "table" && !consumedFirstTable) {
      const lowerHeaders = block.headers.map((h) => h.toLowerCase());
      const hexCol = lowerHeaders.findIndex((h) => h.includes("hex") || h.includes("code") || h.includes("value"));
      const nameCol = lowerHeaders.findIndex((h) => h.includes("name") || h.includes("color") || h.includes("colour") || h.includes("token"));
      const useCol = lowerHeaders.findIndex((h) => h.includes("use") || h.includes("role") || h.includes("usage") || h.includes("purpose"));
      const shareCol = lowerHeaders.findIndex((h) => h.includes("share") || h.includes("%") || h.includes("weight") || h.includes("proportion"));

      const candidateRows = block.rows
        .map((row) => {
          const hexText = hexCol >= 0 ? row.cells[hexCol] : row.cells.find((c) => HEX_RE.test(c)) ?? "";
          const hex = normalizeHex(hexText);
          if (!hex) return null;
          const name = (nameCol >= 0 ? row.cells[nameCol] : row.cells[0] ?? hex).replace(/\*\*/g, "").trim();
          const use = (useCol >= 0 ? row.cells[useCol] : row.cells[2] ?? "").trim();
          const shareCell = shareCol >= 0 ? row.cells[shareCol] : "";
          const pctMatch = shareCell.match(PERCENT_RE) ?? use.match(PERCENT_RE);
          const explicitShare = pctMatch ? Number(pctMatch[1]) : null;
          // If use is a short category label like "Neutrals", "Primary blues", "Accents", treat as group too
          const group = use.length > 0 && use.length <= 24 && !use.includes(",") && !use.includes(":") ? use : undefined;
          return {
            swatch: {
              name,
              hex,
              use,
              group,
              shareExplicit: explicitShare !== null,
              sources: row.sources,
              confidence: row.confidence,
              isLight: isLightColor(hex),
            },
            explicitShare,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (candidateRows.length > 0) {
        consumedFirstTable = true;
        candidateRows.forEach((item) => {
          swatchesRaw.push(item.swatch);
          rawExplicitShares.push(item.explicitShare);
        });
        continue;
      }
    }

    if (block.type === "heading" && block.level <= 2) {
      inRulesSection = isRulesHeading(block.text);
      if (inRulesSection) continue;
    }

    if (inRulesSection && block.type === "list") {
      rules.push(...block.items);
      continue;
    }

    remainingBlocks.push(block);
  }

  // Fallback: if no Markdown table had hex codes, scan list items for hex values
  if (swatchesRaw.length === 0) {
    const allLists = blocks.filter((b): b is Extract<MarkdownBlock, { type: "list" }> => b.type === "list");
    for (const list of allLists) {
      for (const item of list.items) {
        const hex = normalizeHex(item.text);
        if (!hex) continue;
        const boldMatch = item.text.match(/\*\*([^*]+)\*\*/);
        const name = boldMatch ? boldMatch[1].trim() : hex;
        const pctMatch = item.text.match(PERCENT_RE);
        swatchesRaw.push({
          name,
          hex,
          use: item.text.replace(/\*\*[^*]+\*\*:?\s*/, "").replace(HEX_RE, "").replace(/^\s*[-—–:]\s*/, "").trim(),
          shareExplicit: Boolean(pctMatch),
          sources: item.sources,
          confidence: item.confidence,
          isLight: isLightColor(hex),
        });
        rawExplicitShares.push(pctMatch ? Number(pctMatch[1]) : null);
      }
    }
  }

  const hasExplicitShares = rawExplicitShares.some((s) => s !== null);
  const weights = swatchesRaw.map((s, idx) => rawExplicitShares[idx] ?? inferSwatchWeight(s.name, s.use, idx));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  const swatches: ColorSwatch[] = swatchesRaw.map((s, idx) => ({
    ...s,
    sharePercent: Math.max(3, Math.round((weights[idx] / totalWeight) * 100)),
  }));

  return { title, swatches, hasExplicitShares, rules, remainingBlocks, conflicts };
}

function classifyFont(fontFamily: string, role: string, notes: string): TypeClassification {
  const hay = `${fontFamily} ${role} ${notes}`.toLowerCase();
  if (/(mono|code|tabular|eyebrow|label|number)/.test(hay)) return "mono";
  if (/(tiempos|serif|garamond|georgia|editorial|pull quote)/.test(hay)) return "serif";
  if (/(display|headline|heading|disp|title)/.test(hay)) return "display";
  return "sans";
}

export function parseTypographyFile(
  body: string,
  frontmatter: FileFrontmatter = {},
): ParsedTypographyFile {
  const fileConfidence = normalizeConfidence(frontmatter.confidence);
  const conflicts = extractConflicts(body, frontmatter);
  const blocks = parseMarkdownBlocks(body, fileConfidence);

  let title = "Typography";
  const roles: TypeRole[] = [];
  const rules: ParsedRuleItem[] = [];
  const remainingBlocks: MarkdownBlock[] = [];
  const sampleQuotes: string[] = [];
  let inRulesSection = false;

  const extractQuotes = (text: string) => {
    for (const m of text.matchAll(/"([^"]{6,90})"/g)) {
      const q = m[1].trim();
      if (q && !sampleQuotes.includes(q)) sampleQuotes.push(q);
    }
  };

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 1 && title === "Typography") {
      title = block.text;
      continue;
    }

    if (block.type === "heading" && block.level <= 2) {
      inRulesSection = isRulesHeading(block.text);
      if (inRulesSection) continue;
    }

    if (block.type === "list") {
      for (const item of block.items) {
        extractQuotes(item.text);

        if (!inRulesSection) {
          // Pattern A: "Headlines: **Haas Grotesk Display** (`Haas Grot Disp`), tight and large, sentence case."
          const patternA = item.text.match(/^([^:*]{2,48}):\s*\*\*([^*]+)\*\*(?:\s*\(`([^`]+)`\))?(?:[,.\s—–-]*(.*))?$/);
          if (patternA) {
            const role = patternA[1].trim();
            const fontFamily = patternA[2].trim();
            const cssFamily = patternA[3]?.trim();
            const notes = (patternA[4] ?? "").replace(/^[,.\s—–-]+/, "").trim();
            roles.push({
              role,
              fontFamily,
              cssFamily,
              classification: classifyFont(fontFamily, role, notes),
              notes,
              sources: item.sources,
              confidence: item.confidence,
            });
            continue;
          }

          // Pattern B: "**ABC Diatype**: Headings, interface and running text"
          const patternB = item.text.match(/^\*\*([^*]+)\*\*(?:\s*\(`([^`]+)`\))?\s*:\s*(.+)$/);
          if (patternB) {
            const fontFamily = patternB[1].trim();
            const cssFamily = patternB[2]?.trim();
            const rest = patternB[3].trim();
            const [firstClause, ...otherClauses] = rest.split(",").map((s) => s.trim());
            const role = firstClause || "Typeface";
            const notes = otherClauses.length > 0 ? otherClauses.join(", ") : rest;
            roles.push({
              role,
              fontFamily,
              cssFamily,
              classification: classifyFont(fontFamily, role, rest),
              notes,
              sources: item.sources,
              confidence: item.confidence,
            });
            continue;
          }
        }

        rules.push(item);
      }
      continue;
    }

    if (block.type === "paragraph") {
      extractQuotes(block.text);
    }

    remainingBlocks.push(block);
  }

  return { title, roles, sampleQuotes, rules, remainingBlocks, conflicts };
}

function isLightLogoVariant(alt: string, rawPath: string): boolean {
  const hay = `${alt} ${rawPath}`.toLowerCase();
  return /[-_\s]light\b|white|inverted|on-dark/.test(hay);
}

function humanizeAssetFilename(rawPath: string): string {
  const filename = rawPath.split("/").pop() ?? rawPath;
  const cleaned = filename
    .replace(/\.[a-f0-9]{8,}\.webp$/i, "")
    .replace(/\.\d{3,4}$/i, "")
    .replace(/\.(svg|png|jpg|jpeg|webp|gif)$/i, "")
    .replace(/\.(png|jpg|jpeg)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!cleaned) return filename;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function isImageAssetPath(assetPath: string): boolean {
  const ext = assetPath.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(ext);
}

export function parseLogoFile(
  body: string,
  brand: string,
  brandAssets: AssetMeta[] = [],
  frontmatter: FileFrontmatter = {},
): ParsedLogoFile {
  const fileConfidence = normalizeConfidence(frontmatter.confidence);
  const conflicts = extractConflicts(body, frontmatter);
  const blocks = parseMarkdownBlocks(body, fileConfidence);

  let title = "Logo";
  const assets: LogoAssetItem[] = [];
  const seenPaths = new Set<string>();
  const rules: ParsedRuleItem[] = [];
  const remainingBlocks: MarkdownBlock[] = [];
  let inRulesSection = false;
  let inOtherSection = false;

  const metaByPath = new Map(brandAssets.map((a) => [a.path.replace(/^\/+/, ""), a]));

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 1 && title === "Logo") {
      title = block.text;
      continue;
    }
    if (block.type === "heading" && block.level <= 2) {
      inRulesSection = isRulesHeading(block.text);
      inOtherSection = !inRulesSection;
      if (inRulesSection) continue;
    }
    if (block.type === "image") {
      const normalizedRel = block.rawPath.replace(/^\.\/+/, "").replace(/^\/+/, "");
      if (seenPaths.has(normalizedRel)) continue;
      seenPaths.add(normalizedRel);
      assets.push({
        alt: block.alt || humanizeAssetFilename(normalizedRel),
        rawPath: normalizedRel,
        url: resolveAssetUrl(brand, normalizedRel),
        defaultSurface: isLightLogoVariant(block.alt, normalizedRel) ? "dark" : "light",
        meta: metaByPath.get(normalizedRel),
      });
      continue;
    }
    if (block.type === "list" && (inRulesSection || (!inOtherSection && assets.length > 0))) {
      rules.push(...block.items);
      continue;
    }
    remainingBlocks.push(block);
  }

  return { title, assets, rules, remainingBlocks, conflicts };
}

export function parseImageryFile(
  body: string,
  brand: string,
  brandAssets: AssetMeta[] = [],
  frontmatter: FileFrontmatter = {},
): ParsedImageryFile {
  const fileConfidence = normalizeConfidence(frontmatter.confidence);
  const conflicts = extractConflicts(body, frontmatter);
  const blocks = parseMarkdownBlocks(body, fileConfidence);

  let title = "Imagery";
  const assets: ImageryAssetItem[] = [];
  const seenPaths = new Set<string>();
  const rules: ParsedRuleItem[] = [];
  const remainingBlocks: MarkdownBlock[] = [];
  let inRulesSection = false;
  let inOtherSection = false;

  const metaByPath = new Map(brandAssets.map((a) => [a.path.replace(/^\/+/, ""), a]));

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 1 && title === "Imagery") {
      title = block.text;
      continue;
    }
    if (block.type === "heading" && block.level <= 2) {
      inRulesSection = isRulesHeading(block.text);
      inOtherSection = !inRulesSection;
      if (inRulesSection) continue;
    }
    if (block.type === "image") {
      const normalizedRel = block.rawPath.replace(/^\.\/+/, "").replace(/^\/+/, "");
      if (seenPaths.has(normalizedRel)) continue;
      seenPaths.add(normalizedRel);
      assets.push({
        caption: block.alt || humanizeAssetFilename(normalizedRel),
        rawPath: normalizedRel,
        url: resolveAssetUrl(brand, normalizedRel),
        meta: metaByPath.get(normalizedRel),
      });
      continue;
    }
    if (block.type === "list" && (inRulesSection || (!inOtherSection && !block.ordered))) {
      rules.push(...block.items);
      continue;
    }
    remainingBlocks.push(block);
  }

  // Include non-logo Brand image Assets (e.g. brandbook illustrations, photography) in the imagery gallery
  for (const asset of brandAssets) {
    const normalizedRel = asset.path.replace(/^\/+/, "");
    if (seenPaths.has(normalizedRel)) continue;
    if (!isImageAssetPath(normalizedRel)) continue;
    if (/^assets\/logo\//i.test(normalizedRel)) continue;
    seenPaths.add(normalizedRel);
    assets.push({
      caption: humanizeAssetFilename(normalizedRel),
      rawPath: normalizedRel,
      url: resolveAssetUrl(brand, normalizedRel),
      meta: asset,
    });
  }

  return { title, assets, rules, remainingBlocks, conflicts };
}

function matchAvailablePaths(rawRef: string, availablePaths: string[]): string[] {
  const cleaned = rawRef.trim().replace(/^\/+/, "");
  if (availablePaths.includes(cleaned)) return [cleaned];
  if (cleaned.endsWith("/")) {
    return availablePaths.filter((p) => p.startsWith(cleaned));
  }
  if (cleaned.includes("<") || cleaned.includes("*")) {
    const pattern = cleaned
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/<[^>]+>/g, "[^/]+")
      .replace(/\\\*\\\*/g, ".*")
      .replace(/\\\*/g, "[^/]*");
    try {
      const re = new RegExp(`^${pattern}$`);
      return availablePaths.filter((p) => re.test(p));
    } catch {
      return [];
    }
  }
  return availablePaths.filter((p) => p === cleaned || p.startsWith(`${cleaned}/`));
}

export function parseReadmeFile(
  body: string,
  availablePaths: string[] = [],
  frontmatter: FileFrontmatter = {},
): ParsedReadmeFile {
  const fileConfidence = normalizeConfidence(frontmatter.confidence);
  const conflicts = extractConflicts(body, frontmatter);
  const blocks = parseMarkdownBlocks(body, fileConfidence);

  let title = "Brand home";
  let intro = "";
  let introSources: RuleSource[] = [];
  let introConfidence: Confidence = fileConfidence ?? "medium";
  let oneLiner: string | undefined;
  let oneLinerSources: RuleSource[] = [];
  let oneLinerConfidence: Confidence = fileConfidence ?? "medium";
  const whereToLook: ReadmeNavCard[] = [];
  const always: ParsedRuleItem[] = [];
  const extraBlocks: MarkdownBlock[] = [];

  let section: "intro" | "one-liner" | "where" | "always" | "other" = "intro";

  for (const block of blocks) {
    if (block.type === "heading" && block.level === 1 && title === "Brand home") {
      title = block.text;
      continue;
    }

    if (block.type === "heading" && block.level === 2) {
      const h = block.text.toLowerCase();
      if (h.includes("one line")) {
        section = "one-liner";
        continue;
      }
      if (h.includes("where to look")) {
        section = "where";
        continue;
      }
      if (h === "always" || h.includes("non-negotiable")) {
        section = "always";
        continue;
      }
      section = "other";
      extraBlocks.push(block);
      continue;
    }

    if (section === "intro" && block.type === "paragraph" && !intro) {
      intro = block.text;
      introSources = block.sources;
      introConfidence = block.confidence;
      continue;
    }

    if (section === "one-liner" && (block.type === "paragraph" || block.type === "blockquote") && !oneLiner) {
      oneLiner = block.text;
      oneLinerSources = block.sources;
      oneLinerConfidence = block.confidence;
      continue;
    }

    if (section === "where" && block.type === "list") {
      for (const item of block.items) {
        const refMatches = [...item.text.matchAll(/`([^`]+)`/g)];
        const rawRefs = refMatches.map((m) => m[1].trim());
        const lastRef = refMatches[refMatches.length - 1];
        const refsEnd = lastRef ? (lastRef.index ?? 0) + lastRef[0].length : 0;
        const colonIdx = item.text.indexOf(":", refsEnd);
        const description =
          colonIdx >= 0 ? item.text.slice(colonIdx + 1).trim() : item.text.replace(/`[^`]+`/g, "").trim();
        const matchedSet = new Set<string>();
        for (const ref of rawRefs) {
          for (const matched of matchAvailablePaths(ref, availablePaths)) {
            matchedSet.add(matched);
          }
        }
        const matchedPaths = [...matchedSet];
        const firstRef = rawRefs[0] ?? "";
        const label =
          rawRefs.length === 1
            ? firstRef
            : firstRef.includes("/")
              ? `${firstRef.split("/")[0]}/`
              : rawRefs.join(", ") || "Section";

        whereToLook.push({
          label,
          description: description || item.text,
          primaryPath: matchedPaths[0],
          matchedPaths,
          rawRefs,
        });
      }
      continue;
    }

    if (section === "always" && block.type === "list") {
      always.push(...block.items);
      continue;
    }

    extraBlocks.push(block);
  }

  return {
    title,
    intro,
    introSources,
    introConfidence,
    oneLiner,
    oneLinerSources,
    oneLinerConfidence,
    whereToLook,
    always,
    extraBlocks,
    conflicts,
  };
}

export function splitFrontmatter(content: string): { frontmatter: FileFrontmatter; body: string } {
  return parseFrontmatter(content);
}
