import {
  parseRules,
  verdictFor,
  type BrandFile,
  type BrandId,
  type FilePath,
  type PoliceIssue,
  type RetrievalEvent,
  type Verdict,
} from "@/domain";

export type StudioFormat = "video" | "image" | "text";
export type StudioChannel = "tiktok" | "linkedin" | "instagram" | "text" | "image" | "video";

export type FrameVisualMood =
  | "canal"
  | "doorway"
  | "keypad"
  | "living"
  | "balcony-prosecco"
  | "balcony-tea"
  | "endcard"
  | "telli-landscape"
  | "telli-ui"
  | "telli-endcard";

export interface StudioFrame {
  index: number;
  timecode: string;
  durationSec: number;
  scene: string;
  caption: string;
  visualMood: FrameVisualMood;
  palette: { bg: string; fg: string; accent: string };
  showWordmark?: boolean;
  /** Small line above the end-card caption (e.g. "Kreuzberg · Winter 2026"). */
  kicker?: string;
  hasFace?: boolean;
  hasAlcohol?: boolean;
}

export interface RedPenAnnotation {
  id: string;
  label: string;
  shortTag: string;
  severity: "hard" | "soft";
  rule: string;
  path: FilePath;
  source: string;
  fix: string;
  targetType: "frame" | "line" | "canvas";
  frameIndex?: number;
  lineText?: string;
  position?: { x: number; y: number };
  resolvedInNext?: boolean;
}

export interface WhyChip {
  id: string;
  label: string;
  kind: "reference" | "slack" | "file" | "never-this" | "direction" | "skill" | "human";
  detail: string;
  quote?: string;
  targetPath?: FilePath;
  href?: string;
  annotationId?: string;
  weight?: number;
}

export interface StudioVersion {
  versionNumber: number;
  label: string;
  ts: string;
  client: string;
  score: number;
  verdict: Verdict;
  issues: PoliceIssue[];
  annotations: RedPenAnnotation[];
  format: StudioFormat;
  mediaUrl?: string;
  frames?: StudioFrame[];
  copy?: string;
  hashtags?: string[];
  imageUrl?: string;
  imageCaption?: string;
  summary: string;
  whyChips: WhyChip[];
}

export interface StudioDiffItem {
  id: string;
  kind: "removed" | "replaced" | "kept";
  target: string;
  before: string;
  after: string;
  rule: string;
  source: string;
}

export interface StudioPiece {
  id: string;
  brand: BrandId;
  title: string;
  brief: string;
  channel: StudioChannel;
  format: StudioFormat;
  client: string;
  updatedAt: string;
  latestScore: number;
  latestVerdict: Verdict;
  versions: StudioVersion[];
  diffSummary: StudioDiffItem[];
  isDemoPreview?: boolean;
}

const SESSION_WINDOW_MS = 30 * 60 * 1000;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)(?:[?#].*)?$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/i;

/** Real `brand_police` calls log flat args: one of text / images / path / url / scene (plus `type`). */
function mediaLocation(args: Record<string, unknown>): string | undefined {
  return asString(args.url) ?? asString(args.path);
}

function channelToFormat(channel: StudioChannel, args: Record<string, unknown>): StudioFormat {
  if (asString(args.mediaUrl) || Array.isArray(args.frames)) return "video";
  const content = asRecord(args.content);
  if (content?.type === "scene_spec" || content?.type === "file") return "video";
  if (content?.type === "image_base64" || asString(args.imageUrl)) return "image";
  if (content?.type === "text" || asString(args.copy) || asString(args.text)) return "text";
  if (args.scene !== undefined || args.type === "scene") return "video";
  if (args.images !== undefined || args.type === "images") return "image";
  const location = mediaLocation(args);
  if (location && VIDEO_EXT.test(location)) return "video";
  if (location && IMAGE_EXT.test(location)) return "image";
  if (channel === "tiktok" || channel === "video") return "video";
  if (channel === "image" || channel === "instagram") return "image";
  return "text";
}

function normalizeChannel(raw: unknown): StudioChannel {
  const val = asString(raw)?.toLowerCase();
  if (
    val === "tiktok" ||
    val === "linkedin" ||
    val === "instagram" ||
    val === "text" ||
    val === "image" ||
    val === "video"
  ) {
    return val;
  }
  return "text";
}

function parseIssuesFromEvent(event: RetrievalEvent): PoliceIssue[] {
  const args = event.args ?? {};
  const resultObj = asRecord(args.result);
  const rawIssues = Array.isArray(args.issues)
    ? args.issues
    : Array.isArray(resultObj?.issues)
      ? resultObj.issues
      : [];

  const parsed: PoliceIssue[] = [];
  for (const item of rawIssues) {
    const rec = asRecord(item);
    if (!rec) continue;
    const rule = asString(rec.rule);
    if (!rule) continue;
    parsed.push({
      rule,
      path: asString(rec.path) ?? "identity/imagery.md",
      source: asString(rec.source) ?? "human:Head of Brand",
      severity: rec.severity === "soft" ? "soft" : "hard",
      fix: asString(rec.fix) ?? "Update output to satisfy this Brand Rule.",
    });
  }

  if (parsed.length > 0) return parsed;

  const summary = event.resultSummary ?? "";
  const matches = [...summary.matchAll(/\[(hard|soft)\]\s*([^;]+)/gi)];
  for (const m of matches) {
    parsed.push({
      rule: m[2].trim(),
      path: "identity/imagery.md",
      source: "human:Head of Brand",
      severity: m[1].toLowerCase() === "soft" ? "soft" : "hard",
      fix: `Resolve: ${m[2].trim()}`,
    });
  }
  return parsed;
}

/** Reads the Verdict and hard-issue count from a real brand-police summary ("fail 42: 2 hard, 1 soft"). */
function parseSummaryVerdict(summary: string): { verdict?: Verdict; hard?: number } {
  const verdictMatch = summary.match(/^\s*(pass|needs[_ ]human|fail)\b/i);
  const verdict = verdictMatch
    ? (verdictMatch[1].toLowerCase().replace(" ", "_") as Verdict)
    : undefined;
  const hardMatch = summary.match(/(\d+)\s+hard\b/i);
  return { verdict, hard: hardMatch ? Number(hardMatch[1]) : undefined };
}

function parseFramesFromEvent(event: RetrievalEvent, brand: BrandId): StudioFrame[] | undefined {
  const args = event.args ?? {};
  const content = asRecord(args.content);
  const spec = asRecord(content?.spec) ?? asRecord(args.scene_spec) ?? asRecord(args.scene);
  const rawFrames = Array.isArray(args.frames)
    ? args.frames
    : Array.isArray(spec?.frames)
      ? spec.frames
      : Array.isArray(spec?.shots)
        ? spec.shots
        : Array.isArray(spec?.scenes)
          ? spec.scenes
          : undefined;

  if (!rawFrames || rawFrames.length === 0) return undefined;

  const defaultPalette =
    brand === "telli"
      ? { bg: "#FCFAF5", fg: "#252525", accent: "#004FE1" }
      : { bg: "#121212", fg: "#FFFFFF", accent: "#DDF299" };

  return rawFrames.map((item, idx) => {
    const rec = asRecord(item) ?? {};
    const paletteRec = asRecord(rec.palette);
    return {
      index: typeof rec.index === "number" ? rec.index : idx + 1,
      timecode: asString(rec.timecode) ?? `0:${String(idx * 4).padStart(2, "0")}`,
      durationSec: typeof rec.durationSec === "number" ? rec.durationSec : 4,
      scene: asString(rec.scene) ?? asString(rec.description) ?? asString(rec.text) ?? `Shot ${idx + 1}`,
      caption: asString(rec.caption) ?? asString(rec.text) ?? "",
      visualMood: (asString(rec.visualMood) as FrameVisualMood | undefined) ?? "living",
      palette: {
        bg: asString(paletteRec?.bg) ?? defaultPalette.bg,
        fg: asString(paletteRec?.fg) ?? defaultPalette.fg,
        accent: asString(paletteRec?.accent) ?? defaultPalette.accent,
      },
      showWordmark: Boolean(rec.showWordmark),
      kicker: asString(rec.kicker),
      hasFace: Boolean(rec.hasFace),
      hasAlcohol: Boolean(rec.hasAlcohol),
    };
  });
}

function parseMediaFromEvent(
  args: Record<string, unknown>,
  format: StudioFormat,
): { mediaUrl?: string; imageUrl?: string } {
  const location = mediaLocation(args);
  const browsable = location && /^(https:\/\/|\/api\/)/.test(location) ? location : undefined;
  const firstImage = Array.isArray(args.images) ? asRecord(args.images[0]) : undefined;
  const base64 = asString(firstImage?.base64);
  const mime = asString(firstImage?.mime);
  const inlineImage =
    base64 && mime && /^image\/[a-z0-9.+-]+$/i.test(mime) ? `data:${mime};base64,${base64}` : undefined;
  return {
    mediaUrl: asString(args.mediaUrl) ?? (format === "video" ? browsable : undefined),
    imageUrl: asString(args.imageUrl) ?? (format === "image" ? (browsable ?? inlineImage) : undefined),
  };
}

function parseCopyFromEvent(event: RetrievalEvent): { copy?: string; hashtags?: string[] } {
  const args = event.args ?? {};
  const content = asRecord(args.content);
  const copy =
    asString(args.copy) ??
    asString(args.text) ??
    (content?.type === "text" ? asString(content.text) : undefined);
  const hashtags = Array.isArray(args.hashtags)
    ? args.hashtags.filter((h): h is string => typeof h === "string")
    : undefined;
  return { copy, hashtags };
}

function shortRuleTag(rule: string): string {
  const lower = rule.toLowerCase();
  if (lower.includes("face")) return "face · rule: no faces";
  if (lower.includes("alcohol") || lower.includes("prosecco") || lower.includes("wine") || lower.includes("drink")) {
    return "alcohol · rule: no alcohol";
  }
  if (lower.includes("hype") || lower.includes("revolutionary") || lower.includes("game-changer")) {
    return "hype word · rule: no hype";
  }
  if (lower.includes("unit") || lower.includes("customer")) {
    return "vocabulary · say apartment & guests";
  }
  if (lower.includes("hashtag")) return "hashtags · max 3";
  if (lower.includes("neon") || lower.includes("colour") || lower.includes("color") || lower.includes("palette")) {
    return "palette · off-brand hue";
  }
  if (lower.includes("wordmark") || lower.includes("logo")) return "wordmark · last frame only";
  if (lower.includes("stock") || lower.includes("robotic") || lower.includes("cold")) {
    return "tone · lead with human warmth";
  }
  const clean = rule.replace(/\.$/, "").trim();
  return clean.length > 36 ? `${clean.slice(0, 35)}…` : clean;
}

function findTargetFrameIndex(issue: PoliceIssue, frames: StudioFrame[], fallbackIdx: number): number {
  const combined = `${issue.rule} ${issue.fix}`.toLowerCase();
  const explicit = combined.match(/(?:frame|shot)\s*#?(\d+)/);
  if (explicit) {
    const n = Number(explicit[1]);
    if (frames.some((f) => f.index === n)) return n;
  }
  if (combined.includes("face") || combined.includes("guest")) {
    const match = frames.find((f) => f.hasFace || /face|couple|laugh|guest/i.test(f.scene));
    if (match) return match.index;
  }
  if (combined.includes("alcohol") || combined.includes("prosecco") || combined.includes("wine")) {
    const match = frames.find((f) => f.hasAlcohol || /prosecco|wine|alcohol|toast|cocktail/i.test(f.scene));
    if (match) return match.index;
  }
  if (combined.includes("wordmark") || combined.includes("logo")) {
    const match = frames.find((f) => f.showWordmark);
    if (match) return match.index;
  }
  return frames[Math.min(fallbackIdx, frames.length - 1)]?.index ?? 1;
}

function findTargetLineText(issue: PoliceIssue, copy: string): string | undefined {
  const combined = `${issue.rule} ${issue.fix}`.toLowerCase();
  const lines = copy.split("\n").map((l) => l.trim()).filter(Boolean);

  const quoted = [...`${issue.rule} ${issue.fix}`.matchAll(/"([^"]{2,40})"/g)].map((m) => m[1]);
  for (const term of quoted) {
    const hit = lines.find((l) => l.toLowerCase().includes(term.toLowerCase()));
    if (hit) return term;
  }

  const keywords = ["revolutionary", "game-changer", "unleash", "disrupt", "units", "unit", "customers", "#"];
  for (const kw of keywords) {
    if (combined.includes(kw)) {
      const hit = lines.find((l) => l.toLowerCase().includes(kw));
      if (hit) return kw === "#" ? hit : kw;
    }
  }
  return lines[0];
}

/** Converts brand-police issues into positioned red-pen annotations for the Studio canvas. */
export function extractRedPenAnnotations(
  issues: PoliceIssue[],
  format: StudioFormat,
  frames?: StudioFrame[],
  copy?: string,
): RedPenAnnotation[] {
  return issues.map((issue, idx) => {
    const shortTag = shortRuleTag(issue.rule);
    if (format === "video" && frames && frames.length > 0) {
      const frameIndex = findTargetFrameIndex(issue, frames, idx + 1);
      return {
        id: `ann-${idx + 1}-f${frameIndex}`,
        label: `Frame ${frameIndex} · ${shortTag}`,
        shortTag,
        severity: issue.severity,
        rule: issue.rule,
        path: issue.path,
        source: issue.source,
        fix: issue.fix,
        targetType: "frame",
        frameIndex,
        position: idx % 2 === 0 ? { x: 52, y: 38 } : { x: 46, y: 54 },
      };
    }

    if (format === "text" && copy) {
      const lineText = findTargetLineText(issue, copy);
      return {
        id: `ann-${idx + 1}-line`,
        label: lineText ? `"${lineText.slice(0, 28)}" · ${shortTag}` : shortTag,
        shortTag,
        severity: issue.severity,
        rule: issue.rule,
        path: issue.path,
        source: issue.source,
        fix: issue.fix,
        targetType: "line",
        lineText,
      };
    }

    return {
      id: `ann-${idx + 1}-canvas`,
      label: shortTag,
      shortTag,
      severity: issue.severity,
      rule: issue.rule,
      path: issue.path,
      source: issue.source,
      fix: issue.fix,
      targetType: "canvas",
      position: idx === 0 ? { x: 30, y: 34 } : { x: 66, y: 58 },
    };
  });
}

/** Splits a line into plain and annotated segments; every annotation phrase is marked (first match wins on overlap). */
export function highlightSegments(
  line: string,
  annotations: RedPenAnnotation[],
): { text: string; ann?: RedPenAnnotation }[] {
  const lower = line.toLowerCase();
  const ranges: { start: number; end: number; ann: RedPenAnnotation }[] = [];
  for (const ann of annotations) {
    if (!ann.lineText) continue;
    const needle = ann.lineText.toLowerCase();
    let from = 0;
    while (needle && from <= lower.length) {
      const idx = lower.indexOf(needle, from);
      if (idx < 0) break;
      const end = idx + needle.length;
      if (!ranges.some((r) => idx < r.end && end > r.start)) ranges.push({ start: idx, end, ann });
      from = end;
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const out: { text: string; ann?: RedPenAnnotation }[] = [];
  let pos = 0;
  for (const r of ranges) {
    if (r.start > pos) out.push({ text: line.slice(pos, r.start) });
    out.push({ text: line.slice(r.start, r.end), ann: r.ann });
    pos = r.end;
  }
  if (pos < line.length) out.push({ text: line.slice(pos) });
  return out;
}

function fileHref(brand: BrandId, path: FilePath): string {
  return `/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(path)}`;
}

function parseWeightFromFile(file: BrandFile): number | undefined {
  const w = file.frontmatter?.weight;
  if (typeof w === "number") return w;
  if (typeof w === "string" && !Number.isNaN(Number(w))) return Number(w);
  return undefined;
}

/**
 * Derives "Why it looks like this" chips tracing each creative choice to real Files,
 * References, Slack rules, and v1 red-pen corrections.
 */
export function buildWhyChips(params: {
  brand: BrandId;
  channel: StudioChannel;
  format: StudioFormat;
  versionIndex: number;
  version: Pick<StudioVersion, "issues" | "annotations" | "summary">;
  previousVersion?: StudioVersion;
  events: RetrievalEvent[];
  files: BrandFile[];
  explicitSources?: { label: string; kind: WhyChip["kind"]; path?: FilePath; detail: string; quote?: string; weight?: number }[];
}): WhyChip[] {
  const { brand, channel, format, versionIndex, previousVersion, events, files, explicitSources } = params;
  const fileByPath = new Map(files.map((f) => [f.path, f]));
  const chips: WhyChip[] = [];
  const seen = new Set<string>();

  const push = (chip: WhyChip) => {
    const key = `${chip.kind}:${chip.label.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    chips.push(chip);
  };

  for (const s of explicitSources ?? []) {
    const resolvedPath = s.path && fileByPath.has(s.path) ? s.path : undefined;
    push({
      id: `chip-${slugify(s.label)}`,
      label: s.label,
      kind: s.kind,
      detail: s.detail,
      quote: s.quote,
      targetPath: resolvedPath,
      href: resolvedPath ? fileHref(brand, resolvedPath) : undefined,
      weight: s.weight,
    });
  }

  const refFiles = files
    .filter((f) => f.path.startsWith("references/") && f.path.endsWith(".md"))
    .sort((a, b) => (parseWeightFromFile(b) ?? 0) - (parseWeightFromFile(a) ?? 0));

  for (const rf of refFiles.slice(0, 2)) {
    const name = rf.path.replace(/^references\//, "").replace(/\.md$/, "");
    const weight = parseWeightFromFile(rf);
    const scope = typeof rf.frontmatter?.scope === "string" ? rf.frontmatter.scope : "brand reference";
    const borrowLine = rf.content.match(/^-\s+(.+?)(?:\s+\[src:[^\]]+\])?$/m)?.[1];
    push({
      id: `chip-ref-${name}`,
      label: weight !== undefined ? `ref:${name} ${weight}` : `ref:${name}`,
      kind: "reference",
      detail: `Reference (${scope}) · ${rf.path}`,
      quote: borrowLine ?? rf.frontmatter?.how_to_use,
      targetPath: rf.path,
      href: fileHref(brand, rf.path),
      weight,
    });
  }

  const slackRules: { detail: string; text: string; path: FilePath }[] = [];
  for (const f of files) {
    for (const r of parseRules(f.content, f.path)) {
      for (const src of r.sources) {
        if (src.kind === "slack") {
          slackRules.push({ detail: src.detail, text: r.text, path: f.path });
        }
      }
    }
  }
  for (const sr of slackRules.slice(0, 2)) {
    const tag = sr.detail.startsWith("@") || sr.detail.startsWith("#") ? sr.detail : `@${sr.detail}`;
    push({
      id: `chip-slack-${slugify(sr.detail)}`,
      label: `slack:${tag}`,
      kind: "slack",
      detail: `Rule added from Slack in ${sr.path}`,
      quote: sr.text,
      targetPath: sr.path,
      href: fileHref(brand, sr.path),
    });
  }

  if (previousVersion) {
    for (const ann of previousVersion.annotations) {
      if (ann.source.startsWith("slack:")) {
        const handle = ann.source.slice("slack:".length);
        const resolvedPath = fileByPath.has(ann.path)
          ? ann.path
          : fileByPath.has("identity/imagery.md")
            ? "identity/imagery.md"
            : undefined;
        push({
          id: `chip-slack-${slugify(handle)}`,
          label: `slack:${handle}`,
          kind: "slack",
          detail: `Enforced by brand-police from ${ann.path}`,
          quote: `"${ann.rule}" — ${ann.fix}`,
          targetPath: resolvedPath,
          href: resolvedPath ? fileHref(brand, resolvedPath) : undefined,
        });
      }
    }
  }

  const readPaths = new Set<string>();
  for (const ev of events) {
    if (ev.tool === "cat" && typeof ev.args?.path === "string") readPaths.add(ev.args.path);
    if (ev.tool === "get_direction") readPaths.add("direction/now.md");
    if (ev.tool === "get_brand") {
      readPaths.add("identity/colors.md");
      readPaths.add("identity/typography.md");
      readPaths.add("voice/tone.md");
    }
    if (ev.tool === "get_skill" && typeof ev.args?.channel === "string") {
      readPaths.add(`skills/${brand}-${ev.args.channel}/SKILL.md`);
    }
  }

  const candidatePaths: { path: FilePath; label: string; kind: WhyChip["kind"] }[] =
    format === "text"
      ? [
          { path: "voice/tone.md", label: "tone.md", kind: "file" },
          { path: "direction/now.md", label: "direction/now.md", kind: "direction" },
          { path: `skills/${brand}-${channel}/SKILL.md`, label: `${brand}-${channel} Skill`, kind: "skill" },
          { path: "identity/colors.md", label: "colors.md", kind: "file" },
        ]
      : [
          { path: "identity/colors.md", label: "colors.md", kind: "file" },
          { path: "identity/typography.md", label: "typography.md", kind: "file" },
          { path: "identity/imagery.md", label: "imagery.md", kind: "file" },
          { path: "direction/now.md", label: "direction/now.md", kind: "direction" },
          { path: `skills/${brand}-${channel}/SKILL.md`, label: `${brand}-${channel} Skill`, kind: "skill" },
        ];

  for (const cand of candidatePaths) {
    const file = fileByPath.get(cand.path);
    if (!file) continue;
    const wasRead = readPaths.has(cand.path);
    push({
      id: `chip-file-${slugify(cand.path)}`,
      label: cand.label,
      kind: cand.kind,
      detail: wasRead ? `Read by Client agent · ${cand.path}` : `Brand home File · ${cand.path}`,
      quote: file.frontmatter?.how_to_use,
      targetPath: cand.path,
      href: fileHref(brand, cand.path),
    });
  }

  if (versionIndex > 0 && previousVersion && previousVersion.annotations.length > 0) {
    const primaryAnn = previousVersion.annotations[0];
    push({
      id: `chip-never-this-v${previousVersion.versionNumber}`,
      label: `never-this v${previousVersion.versionNumber}`,
      kind: "never-this",
      detail: `Fixed ${previousVersion.annotations.length} brand-police issue${previousVersion.annotations.length === 1 ? "" : "s"} from v${previousVersion.versionNumber}`,
      quote: previousVersion.annotations.map((a) => `${a.label} → ${a.fix}`).join(" · "),
      annotationId: primaryAnn.id,
    });
  }

  return chips;
}

function buildDiffSummary(v1: StudioVersion | undefined, v2: StudioVersion | undefined): StudioDiffItem[] {
  if (!v1 || !v2 || v1 === v2) return [];
  const diffs: StudioDiffItem[] = [];

  for (const ann of v1.annotations) {
    const stillPresent = v2.annotations.some((a) => a.rule === ann.rule);
    if (stillPresent) continue;
    if (ann.targetType === "frame" && ann.frameIndex && v1.frames && v2.frames) {
      const f1 = v1.frames.find((f) => f.index === ann.frameIndex);
      const f2 = v2.frames.find((f) => f.index === ann.frameIndex);
      diffs.push({
        id: `diff-${ann.id}`,
        kind: "replaced",
        target: `Frame ${ann.frameIndex}`,
        before: f1 ? `${f1.scene} — "${f1.caption}"` : ann.label,
        after: f2 ? `${f2.scene} — "${f2.caption}"` : ann.fix,
        rule: ann.rule,
        source: ann.source,
      });
    } else {
      diffs.push({
        id: `diff-${ann.id}`,
        kind: "removed",
        target: ann.lineText ? `Copy ("${ann.lineText.slice(0, 24)}")` : ann.shortTag,
        before: ann.label,
        after: ann.fix,
        rule: ann.rule,
        source: ann.source,
      });
    }
  }
  return diffs;
}

/**
 * Groups `brand_police` Retrieval log events into versioned Studio pieces (v1, v2, ...),
 * attaches red-pen annotations, v1→v2 diffs, and dynamically resolved "Why it looks like this" chips.
 */
export function groupStudioPieces(
  brand: BrandId,
  events: RetrievalEvent[],
  files: BrandFile[],
): StudioPiece[] {
  const policeEvents = events
    .filter((e) => e.tool === "brand_police" || e.tool === "brand-police")
    .slice()
    .sort((a, b) => a.ts.localeCompare(b.ts));

  if (policeEvents.length === 0) return [];

  interface Bucket {
    id: string;
    title: string;
    brief: string;
    channel: StudioChannel;
    client: string;
    lastTs: number;
    events: RetrievalEvent[];
  }

  const buckets: Bucket[] = [];
  const byExplicitKey = new Map<string, Bucket>();

  for (const ev of policeEvents) {
    const args = ev.args ?? {};
    const channel = normalizeChannel(args.kind ?? args.channel);
    const explicitId = asString(args.pieceId) ?? asString(args.piece) ?? asString(args.title);
    const tsMs = Date.parse(ev.ts) || 0;

    let bucket: Bucket | undefined;
    if (explicitId) {
      const key = slugify(explicitId);
      bucket = byExplicitKey.get(key);
      if (!bucket) {
        bucket = {
          id: key,
          title: asString(args.title) ?? explicitId,
          brief: asString(args.brief) ?? `Created by ${ev.client} for ${channel}`,
          channel,
          client: ev.client,
          lastTs: tsMs,
          events: [],
        };
        byExplicitKey.set(key, bucket);
        buckets.push(bucket);
      }
    } else {
      bucket = buckets.find(
        (b) =>
          !byExplicitKey.has(b.id) &&
          b.client === ev.client &&
          b.channel === channel &&
          Math.abs(tsMs - b.lastTs) <= SESSION_WINDOW_MS,
      );
      if (!bucket) {
        const id = `${slugify(ev.client)}-${channel}-${buckets.length + 1}`;
        bucket = {
          id,
          title: `${channel.charAt(0).toUpperCase() + channel.slice(1)} piece · ${ev.client}`,
          brief: asString(args.brief) ?? `Checked by brand-police (${channel})`,
          channel,
          client: ev.client,
          lastTs: tsMs,
          events: [],
        };
        buckets.push(bucket);
      }
    }

    if (asString(args.title)) bucket.title = asString(args.title)!;
    if (asString(args.brief)) bucket.brief = asString(args.brief)!;
    bucket.lastTs = Math.max(bucket.lastTs, tsMs);
    bucket.events.push(ev);
  }

  const pieces: StudioPiece[] = buckets.map((bucket) => {
    const versions: StudioVersion[] = [];

    bucket.events.forEach((ev, idx) => {
      const args = ev.args ?? {};
      const format = channelToFormat(bucket.channel, args);
      const issues = parseIssuesFromEvent(ev);
      const score =
        typeof ev.score === "number"
          ? ev.score
          : typeof args.score === "number"
            ? args.score
            : issues.some((i) => i.severity === "hard")
              ? 60
              : 90;
      const explicitVerdict = asString(args.verdict);
      const fromSummary = parseSummaryVerdict(ev.resultSummary ?? "");
      const verdict: Verdict =
        explicitVerdict === "pass" || explicitVerdict === "needs_human" || explicitVerdict === "fail"
          ? explicitVerdict
          : fromSummary.verdict ??
            ((fromSummary.hard ?? 0) > 0 ? "fail" : verdictFor(score, issues));

      const frames = parseFramesFromEvent(ev, brand);
      const { copy, hashtags } = parseCopyFromEvent(ev);
      const { mediaUrl, imageUrl } = parseMediaFromEvent(args, format);
      const annotations = extractRedPenAnnotations(issues, format, frames, copy);
      const prev = idx > 0 ? versions[idx - 1] : undefined;

      const explicitSources = Array.isArray(args.whySources)
        ? (args.whySources as {
            label: string;
            kind: WhyChip["kind"];
            path?: FilePath;
            detail: string;
            quote?: string;
            weight?: number;
          }[])
        : undefined;

      const version: StudioVersion = {
        versionNumber: idx + 1,
        label: asString(args.versionLabel) ?? `v${idx + 1}`,
        ts: ev.ts,
        client: ev.client,
        score,
        verdict,
        issues,
        annotations,
        format,
        mediaUrl,
        frames,
        copy,
        hashtags,
        imageUrl,
        imageCaption: asString(args.imageCaption),
        summary: ev.resultSummary,
        whyChips: [],
      };

      version.whyChips = buildWhyChips({
        brand,
        channel: bucket.channel,
        format,
        versionIndex: idx,
        version,
        previousVersion: prev,
        events,
        files,
        explicitSources,
      });

      versions.push(version);
    });

    if (versions.length >= 2) {
      const first = versions[0];
      const latest = versions[versions.length - 1];
      for (const ann of first.annotations) {
        ann.resolvedInNext = !latest.annotations.some((a) => a.rule === ann.rule);
      }
    }

    const latest = versions[versions.length - 1];
    return {
      id: bucket.id,
      brand,
      title: bucket.title,
      brief: bucket.brief,
      channel: bucket.channel,
      format: latest.format,
      client: bucket.client,
      updatedAt: latest.ts,
      latestScore: latest.score,
      latestVerdict: latest.verdict,
      versions,
      diffSummary: buildDiffSummary(versions[0], versions[versions.length - 1]),
    };
  });

  return pieces.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Generates realistic ClickHouse Retrieval log events for the Studio demo loop
 * (used by POST /api/brands/[brand]/studio/seed-demo and the instant Demo preview fallback).
 */
export function buildDemoSeedEvents(brand: BrandId, nowMs = Date.now(), runId?: string): RetrievalEvent[] {
  const iso = (offsetSec: number) => new Date(nowMs - offsetSec * 1000).toISOString();
  const withRun = (events: RetrievalEvent[]): RetrievalEvent[] =>
    runId
      ? events.map((ev) =>
          typeof ev.args?.pieceId === "string"
            ? { ...ev, args: { ...ev.args, pieceId: `${ev.args.pieceId}-${runId}` } }
            : ev,
        )
      : events;

  if (brand === "telli") {
    return withRun([
      {
        ts: iso(420),
        brand,
        client: "claude-desktop",
        tool: "get_brand",
        args: { max_rules: 10 },
        resultSummary: "13 colours, 12 rules, 2 skills",
        score: null,
      },
      {
        ts: iso(390),
        brand,
        client: "claude-desktop",
        tool: "cat",
        args: { path: "voice/tone.md" },
        resultSummary: "voice/tone.md v1",
        score: null,
      },
      {
        ts: iso(300),
        brand,
        client: "claude-desktop",
        tool: "brand_police",
        args: {
          pieceId: "telli-linkedin-conversations",
          title: "LinkedIn launch — Conversations that matter",
          brief: "Announce telli AI voice agents for customer-facing ops without sounding robotic.",
          kind: "linkedin",
          versionLabel: "v1",
          copy: "We're thrilled to unleash our revolutionary autonomous voice bot platform that slashes support costs by 70%.\n\nEnterprise customers can deploy automated call deflection in minutes.\n\n#AI #VoiceBot #Disrupt #Automation #SaaS #Growth",
          issues: [
            {
              rule: "Frame customer contact as an opportunity to understand, serve, learn, and win — not cost-slashing automation.",
              path: "voice/tone.md",
              source: "brandbook:brand.telli.com/story",
              severity: "hard",
              fix: "Reframe around meaningful customer conversations; remove 'autonomous voice bot' and 'call deflection'.",
            },
            {
              rule: "Write headlines that carry the campaign line: Talking to a company should be as easy as talking to a friend.",
              path: "voice/tone.md",
              source: "brandbook:brand.telli.com/story",
              severity: "soft",
              fix: "Open with a warm, human line anchored in the campaign promise.",
            },
          ],
        },
        resultSummary: "fail (58): 1 hard, 1 soft — robotic cost-deflection framing",
        score: 58,
      },
      {
        ts: iso(180),
        brand,
        client: "claude-desktop",
        tool: "brand_police",
        args: {
          pieceId: "telli-linkedin-conversations",
          title: "LinkedIn launch — Conversations that matter",
          brief: "Announce telli AI voice agents for customer-facing ops without sounding robotic.",
          kind: "linkedin",
          versionLabel: "v2",
          copy: "Talking to a company should be as easy as talking to a friend.\n\nEvery problem gets smaller the moment somebody listens. telli AI agents run customer-facing operations so every call feels thoughtful, relevant, and genuinely human — even at scale.\n\nTurn customer contact into an opportunity to understand, serve, and learn.\n\n#telli #CustomerExperience",
          issues: [],
        },
        resultSummary: "pass (95): warm human framing, campaign line intact",
        score: 95,
      },
      {
        ts: iso(140),
        brand,
        client: "claude-desktop",
        tool: "brand_police",
        args: {
          pieceId: "telli-golden-hour-card",
          title: "Campaign hero — Golden hour conversation",
          brief: "Social visual pairing telli painterly landscape art with clean offwhite neutral framing.",
          kind: "instagram",
          versionLabel: "v1",
          imageUrl: "/api/brands/telli/assets/brandbook/illustration-hilltop-conversation.jpg.640.af9c614db060.webp",
          imageCaption: "NEON CYAN OVERLAY · 10X CALL DEFLECTION",
          issues: [
            {
              rule: "Lead compositions with neutrals, using blues for emphasis and accents in small doses.",
              path: "identity/colors.md",
              source: "brandbook:brand.telli.com/colors",
              severity: "hard",
              fix: "Replace off-palette neon cyan card with Offwhite (#FCFAF5) surface and Hero blue (#004FE1) accent.",
            },
          ],
        },
        resultSummary: "fail (64): off-palette neon cyan overlay",
        score: 64,
      },
      {
        ts: iso(60),
        brand,
        client: "claude-desktop",
        tool: "brand_police",
        args: {
          pieceId: "telli-golden-hour-card",
          title: "Campaign hero — Golden hour conversation",
          brief: "Social visual pairing telli painterly landscape art with clean offwhite neutral framing.",
          kind: "instagram",
          versionLabel: "v2",
          imageUrl: "/api/brands/telli/assets/brandbook/illustration-hilltop-conversation.jpg.640.af9c614db060.webp",
          imageCaption: "Every problem gets smaller the moment somebody listens.",
          issues: [],
        },
        resultSummary: "pass (93): offwhite neutral canvas + golden hour landscape",
        score: 93,
      },
    ]);
  }

  // Only telli and Arbio ship a demo loop (demo:reset); other Brands show their real Retrieval log only.
  if (brand !== "arbio") return [];

  const pieceTitle = "Arbio TikTok — Kreuzberg winter stays";
  const linkedInTitle = "LinkedIn post — Kreuzberg apartments";

  const arbioV1Frames: StudioFrame[] = [
    {
      index: 1,
      timecode: "0:00",
      durationSec: 4,
      scene: "Landwehr canal at golden hour, soft winter light",
      caption: "Sunday, 9am, Landwehr canal.",
      visualMood: "canal",
      palette: { bg: "#121212", fg: "#FFFFFF", accent: "#DDF299" },
    },
    {
      index: 2,
      timecode: "0:04",
      durationSec: 5,
      scene: "Guest couple laughing at the apartment door, faces to camera",
      caption: "Keys? Already in the box.",
      visualMood: "doorway",
      palette: { bg: "#212121", fg: "#FFFFFF", accent: "#DDF299" },
      hasFace: true,
    },
    {
      index: 3,
      timecode: "0:09",
      durationSec: 4,
      scene: "Kreuzberg loft living room in natural daylight, slow pan",
      caption: "A real home. Not a hotel room.",
      visualMood: "living",
      palette: { bg: "#F3F3F3", fg: "#121212", accent: "#DDF299" },
    },
    {
      index: 4,
      timecode: "0:13",
      durationSec: 4,
      scene: "Couple toasting with prosecco glasses on the balcony",
      caption: "Stay like a local.",
      visualMood: "balcony-prosecco",
      palette: { bg: "#212121", fg: "#FFFFFF", accent: "#DDF299" },
      hasAlcohol: true,
    },
    {
      index: 5,
      timecode: "0:17",
      durationSec: 4,
      scene: "End card — Arbio wordmark bottom centre on Night",
      caption: "You're welcome.",
      visualMood: "endcard",
      palette: { bg: "#121212", fg: "#FFFFFF", accent: "#DDF299" },
      showWordmark: true,
      kicker: "Kreuzberg · Winter 2026",
    },
  ];

  const arbioV2Frames: StudioFrame[] = [
    {
      index: 1,
      timecode: "0:00",
      durationSec: 4,
      scene: "Landwehr canal at golden hour, soft winter light",
      caption: "Sunday, 9am, Landwehr canal.",
      visualMood: "canal",
      palette: { bg: "#121212", fg: "#FFFFFF", accent: "#DDF299" },
    },
    {
      index: 2,
      timecode: "0:04",
      durationSec: 5,
      scene: "Close-up of hands unlocking the smart keypad on warm timber door",
      caption: "Keys? Already on your phone.",
      visualMood: "keypad",
      palette: { bg: "#212121", fg: "#FFFFFF", accent: "#DDF299" },
    },
    {
      index: 3,
      timecode: "0:09",
      durationSec: 4,
      scene: "Sunlit Kreuzberg loft living room, wool throw & oak table",
      caption: "A real home. Not a hotel room.",
      visualMood: "living",
      palette: { bg: "#F3F3F3", fg: "#121212", accent: "#DDF299" },
    },
    {
      index: 4,
      timecode: "0:13",
      durationSec: 4,
      scene: "Warm ceramic mug of tea steaming on balcony table at golden hour",
      caption: "Warm light. Quiet winter stay.",
      visualMood: "balcony-tea",
      palette: { bg: "#212121", fg: "#FFFFFF", accent: "#DDF299" },
    },
    {
      index: 5,
      timecode: "0:17",
      durationSec: 4,
      scene: "End card — Arbio wordmark bottom centre on Night",
      caption: "You're welcome.",
      visualMood: "endcard",
      palette: { bg: "#121212", fg: "#FFFFFF", accent: "#DDF299" },
      showWordmark: true,
      kicker: "Kreuzberg · Winter 2026",
    },
  ];

  return withRun([
    {
      ts: iso(540),
      brand,
      client: "claude-desktop",
      tool: "get_brand",
      args: { max_rules: 10 },
      resultSummary: "8 colours, 10 rules, 3 skills",
      score: null,
    },
    {
      ts: iso(520),
      brand,
      client: "claude-desktop",
      tool: "get_references",
      args: { goal: "Kreuzberg winter stays TikTok", k: 2 },
      resultSummary: "airbnb (0.5), hygge (0.2)",
      score: null,
    },
    {
      ts: iso(500),
      brand,
      client: "claude-desktop",
      tool: "get_direction",
      args: {},
      resultSummary: "direction/now.md: winter stays, self check-in",
      score: null,
    },
    {
      ts: iso(480),
      brand,
      client: "claude-desktop",
      tool: "get_skill",
      args: { channel: "tiktok" },
      resultSummary: `skills/${brand}-tiktok/SKILL.md`,
      score: null,
    },
    {
      ts: iso(360),
      brand,
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        pieceId: "arbio-tiktok-kreuzberg-winter",
        title: pieceTitle,
        brief: "Make a 20s 9:16 TikTok for Arbio's new Kreuzberg apartments this winter.",
        kind: "tiktok",
        versionLabel: "v1",
        frames: arbioV1Frames,
        issues: [
          {
            rule: "Never show guests' faces. Staff from behind or hands only.",
            path: "identity/imagery.md",
            source: "slack:@lena",
            severity: "hard",
            fix: "Replace Frame 2 guest close-up with doorway keypad / hands-only self check-in shot.",
          },
          {
            rule: "No alcohol in any visual or copy.",
            path: "identity/imagery.md",
            source: "slack:@lena",
            severity: "hard",
            fix: "Replace Frame 4 balcony prosecco glasses with a warm ceramic mug of tea in golden-hour light.",
          },
        ],
      },
      resultSummary: "fail (62): 2 hard issues — Frame 2 face (slack:@lena), Frame 4 alcohol (slack:@lena)",
      score: 62,
    },
    {
      ts: iso(180),
      brand,
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        pieceId: "arbio-tiktok-kreuzberg-winter",
        title: pieceTitle,
        brief: "Make a 20s 9:16 TikTok for Arbio's new Kreuzberg apartments this winter.",
        kind: "tiktok",
        versionLabel: "v2",
        frames: arbioV2Frames,
        issues: [],
      },
      resultSummary: "pass (94): 0 issues — hands-only check-in, warm tea balcony shot, Lime highlight on Night",
      score: 94,
    },
    {
      ts: iso(120),
      brand,
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        pieceId: "arbio-linkedin-kreuzberg",
        title: linkedInTitle,
        brief: "Announce 12 new Kreuzberg apartments for winter stays on LinkedIn.",
        kind: "linkedin",
        versionLabel: "v1",
        copy: "Excited to unleash 12 revolutionary new units in Kreuzberg for our Berlin customers!\n\nOur game-changer hospitality tech disrupts short-term stays with frictionless access.\n\n#Berlin #PropTech #Disrupt #Hospitality #Travel #StartupLife",
        issues: [
          {
            rule: 'No hype words: "game-changer", "revolutionary", "unleash", "disrupt".',
            path: "voice/tone.md",
            source: "human:Head of Brand",
            severity: "hard",
            fix: 'Remove "unleash", "revolutionary", "game-changer", and "disrupts"; lead with plain hospitality.',
          },
          {
            rule: 'Say "apartment" or "home", never "unit"; "guests", never "customers".',
            path: "voice/tone.md",
            source: "web:https://arbio.com/en/arbio-for-guests",
            severity: "hard",
            fix: 'Replace "units" with "homes" / "apartments" and "customers" with "guests".',
          },
          {
            rule: "End with one plain call to action, no hashtag walls (max 3 hashtags).",
            path: "skills/arbio-linkedin/SKILL.md",
            source: "linkedin:arbio",
            severity: "soft",
            fix: "Trim 6 hashtags down to at most 3 and close with a plain CTA.",
          },
        ],
      },
      resultSummary: "fail (54): 2 hard issues (hype words, unit/customers), 1 soft issue (hashtag wall)",
      score: 54,
    },
    {
      ts: iso(45),
      brand,
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        pieceId: "arbio-linkedin-kreuzberg",
        title: linkedInTitle,
        brief: "Announce 12 new Kreuzberg apartments for winter stays on LinkedIn.",
        kind: "linkedin",
        versionLabel: "v2",
        copy: "12 new homes by the Landwehr canal.\n\nEvery apartment is designed with local Berlin studios, set up for quiet self check-in, and ready for a weekend or a winter month. Across 2,000+ apartments we average 4.7/5 because tech stays in the background while hospitality stays human.\n\nBook your winter stay at arbio.com. You're welcome.\n\n#Berlin #Kreuzberg #Arbio",
        issues: [],
      },
      resultSummary: "pass (92): concrete opening, real numbers, plain CTA, 3 hashtags",
      score: 92,
    },
  ]);
}

/** Built-in Demo preview pieces rendered immediately when ClickHouse has no `brand_police` events yet. */
export function buildDemoStudioPieces(brand: BrandId, files: BrandFile[]): StudioPiece[] {
  const events = buildDemoSeedEvents(brand);
  return groupStudioPieces(brand, events, files).map((p) => ({
    ...p,
    isDemoPreview: true,
  }));
}

export interface BrandPaletteSwatch {
  name: string;
  hex: string;
}

/** Extracts hex swatches from identity/colors.md so Studio can display Brand identity chips cleanly. */
export function extractBrandColors(files: BrandFile[]): BrandPaletteSwatch[] {
  const colorsFile = files.find((f) => f.path === "identity/colors.md");
  if (!colorsFile) return [];
  const out: BrandPaletteSwatch[] = [];
  for (const line of colorsFile.content.split("\n")) {
    const match = line.match(/^\|\s*([^|]+?)\s*\|\s*(#[0-9a-fA-F]{3,8})\s*\|/);
    if (match) out.push({ name: match[1].trim(), hex: match[2].trim() });
  }
  return out;
}
