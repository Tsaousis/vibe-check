// Mechanical CSS extraction. Counts what the site uses; never decides what is "on brand".

export interface Swatch {
  hex: string; // #RRGGBB
  count: number;
  /** Defined as a CSS custom property (design token), a stronger signal than a one-off value. */
  token: boolean;
}

export interface FontUse {
  family: string;
  count: number;
}

export interface MotionUse {
  durations: { value: string; count: number }[];
  easings: { value: string; count: number }[];
}

const GENERIC_FONTS = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace",
  "ui-rounded", "emoji", "math", "fangsong", "inherit", "initial", "unset", "revert", "-apple-system",
  "blinkmacsystemfont", "apple color emoji", "segoe ui emoji", "segoe ui symbol", "noto color emoji",
]);

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
export const rgbToHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

export function normalizeHex(h: string): string | null {
  const m = h.trim().match(/^#?([0-9a-f]{3,8})$/i);
  if (!m) return null;
  let s = m[1];
  if (s.length === 3 || s.length === 4) s = s.slice(0, 3).split("").map((c) => c + c).join("");
  else if (s.length === 8) s = s.slice(0, 6);
  else if (s.length !== 6) return null;
  return `#${s.toUpperCase()}`;
}

function hslToHex(h: number, s: number, l: number) {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

const COLOR_RE = /#[0-9a-f]{3,8}\b|rgba?\(\s*[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+(?:\s*[,/]\s*[\d.]+%?)?\s*\)|hsla?\(\s*[\d.]+(?:deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi;

/** Parse one CSS colour literal to #RRGGBB, or null if it's (mostly) transparent or unparseable. */
export function parseColor(lit: string): string | null {
  const l = lit.trim().toLowerCase();
  if (l.startsWith("#")) {
    if ((l.length === 5 && l[4] === "0") || (l.length === 9 && parseInt(l.slice(7), 16) < 128)) return null;
    return normalizeHex(l);
  }
  const nums = (l.match(/[\d.]+%?/g) ?? []).map((n) => n);
  const alpha = nums[3] !== undefined ? (nums[3].endsWith("%") ? parseFloat(nums[3]) / 100 : parseFloat(nums[3])) : 1;
  if (alpha < 0.5) return null;
  if (l.startsWith("rgb")) return rgbToHex(parseFloat(nums[0]), parseFloat(nums[1]), parseFloat(nums[2]));
  if (l.startsWith("hsl")) return hslToHex(parseFloat(nums[0]), parseFloat(nums[1]), parseFloat(nums[2]));
  return null;
}

export function extractColors(css: string): Swatch[] {
  const counts = new Map<string, Swatch>();
  const bump = (hex: string, token: boolean) => {
    const s = counts.get(hex) ?? { hex, count: 0, token: false };
    s.count++;
    s.token ||= token;
    counts.set(hex, s);
  };
  for (const decl of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)) {
    for (const m of decl[2].matchAll(COLOR_RE)) {
      const hex = parseColor(m[0]);
      if (hex) bump(hex, true);
    }
  }
  const withoutVars = css.replace(/--[\w-]+\s*:\s*[^;{}]+/g, "");
  for (const m of withoutVars.matchAll(COLOR_RE)) {
    const hex = parseColor(m[0]);
    if (hex) bump(hex, false);
  }
  return [...counts.values()].sort((a, b) => Number(b.token) - Number(a.token) || b.count - a.count);
}

const cleanFamily = (f: string) => f.trim().replace(/^['"]|['"]$/g, "").trim();

export function extractFonts(css: string, extraFamilies: string[] = []): FontUse[] {
  const counts = new Map<string, FontUse>();
  const bump = (family: string, n = 1) => {
    const key = family.toLowerCase();
    if (!family || GENERIC_FONTS.has(key) || key.startsWith("var(") || /placeholder$/i.test(family)) return;
    const f = counts.get(key) ?? { family, count: 0 };
    f.count += n;
    counts.set(key, f);
  };
  for (const m of css.matchAll(/font-family\s*:\s*([^;{}]+)/gi)) {
    const first = m[1].split(",").map(cleanFamily).find((f) => f && !f.toLowerCase().startsWith("var("));
    if (first) bump(first);
  }
  for (const f of extraFamilies) bump(f);
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

/** Families requested from Google Fonts `<link href="https://fonts.googleapis.com/css2?family=...">`. */
export function googleFontFamilies(href: string): string[] {
  try {
    const u = new URL(href);
    if (!u.hostname.endsWith("fonts.googleapis.com")) return [];
    return u.searchParams.getAll("family").flatMap((f) => f.split("|")).map((f) => f.split(":")[0].replace(/\+/g, " ").trim());
  } catch {
    return [];
  }
}

export function extractMotion(css: string): MotionUse {
  const durations = new Map<string, number>();
  const easings = new Map<string, number>();
  for (const m of css.matchAll(/(?:transition|animation)(?:-duration|-timing-function)?\s*:\s*([^;{}]+)/gi)) {
    for (const d of m[1].matchAll(/(?<![\w.-])(\d*\.?\d+m?s)\b/g)) durations.set(d[1], (durations.get(d[1]) ?? 0) + 1);
    for (const e of m[1].matchAll(/cubic-bezier\([^)]*\)|\bease(?:-in-out|-in|-out)?\b|\blinear\b|\bspring\b/g))
      easings.set(e[0].replace(/\s+/g, ""), (easings.get(e[0].replace(/\s+/g, "")) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([value, count]) => ({ value, count }));
  return { durations: top(durations), easings: top(easings) };
}
