import { parseCssColor, type Rgb } from "./color";

/**
 * What brand-police reads from a scene spec (e.g. a Remotion composition's props).
 * The spec has no fixed shape: keys are matched by name anywhere in the JSON.
 */
export interface SceneFacts {
  colors: { value: string; rgb: Rgb; where: string }[];
  fonts: { family: string; where: string }[];
  texts: { text: string; where: string }[];
  /** Start of the hook (first scene marked as hook, else first scene with text), in seconds. */
  hookStartSeconds?: number;
}

const COLOR_KEY = /colou?r|background|bg|fill|stroke|tint/i;
const FONT_KEY = /^font(family|face)?$/i;
const TEXT_KEY = /^(text|caption|captions|title|headline|subtitle|label|copy|body|overlay|cta)$/i;
const GENERIC_FONTS = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "inherit"]);
const SCENE_LIST = /^(scenes|sequences|shots|clips|segments|timeline)$/i;

function firstFamily(v: string): string | null {
  for (const part of v.split(",")) {
    const f = part.trim().replace(/^["']|["']$/g, "");
    if (f && !GENERIC_FONTS.has(f.toLowerCase())) return f;
  }
  return null;
}

function hasText(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  return Object.entries(node as Record<string, unknown>).some(
    ([k, v]) => (TEXT_KEY.test(k) && (typeof v === "string" || Array.isArray(v))) || (typeof v === "object" && hasText(v)),
  );
}

function startSeconds(s: Record<string, unknown>, fps: number): number | undefined {
  for (const k of ["start", "startSeconds", "startTime", "at", "time"]) if (typeof s[k] === "number") return s[k] as number;
  for (const k of ["from", "startFrame"]) if (typeof s[k] === "number") return (s[k] as number) / fps;
  return undefined;
}

export function readScene(spec: unknown): SceneFacts {
  const facts: SceneFacts = { colors: [], fonts: [], texts: [] };
  const root = (typeof spec === "string" ? JSON.parse(spec) : spec) as unknown;
  const fps = typeof (root as { fps?: unknown })?.fps === "number" ? (root as { fps: number }).fps : 30;
  let sceneList: Record<string, unknown>[] | undefined;

  const walk = (node: unknown, where: string, key = "") => {
    if (typeof node === "string") {
      if (COLOR_KEY.test(key) || /^#[0-9a-f]{3,6}$/i.test(node)) {
        const rgb = parseCssColor(node);
        if (rgb) facts.colors.push({ value: node, rgb, where });
      }
      if (FONT_KEY.test(key)) {
        const f = firstFamily(node);
        if (f) facts.fonts.push({ family: f, where });
      }
      if (TEXT_KEY.test(key) && node.trim()) facts.texts.push({ text: node, where });
      return;
    }
    if (Array.isArray(node)) {
      if (SCENE_LIST.test(key) && !sceneList && node.every((n) => n && typeof n === "object")) sceneList = node;
      node.forEach((n, i) => walk(n, SCENE_LIST.test(key) ? `scene ${i + 1}` : where, TEXT_KEY.test(key) ? key : ""));
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, where, k);
    }
  };
  walk(root, "scene spec");

  if (sceneList) {
    const marked = sceneList.find((s) => s.hook === true || /hook/i.test(String(s.role ?? s.type ?? s.kind ?? s.name ?? s.id ?? "")));
    const withStart = sceneList
      .map((s, i) => ({ s, start: startSeconds(s, fps) ?? (i === 0 ? 0 : undefined) }))
      .filter((x) => x.start !== undefined);
    const hook = marked ? withStart.find((x) => x.s === marked) : withStart.filter((x) => hasText(x.s)).sort((a, b) => a.start! - b.start!)[0];
    if (hook) facts.hookStartSeconds = hook.start;
  }
  return facts;
}
