/** Small, dependency-free HTML helpers for connectors (server-rendered pages only). */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", middot: "·", times: "×" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Visible text, one block per line; drops scripts, styles, inline SVG and the <head>. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<head[\s\S]*?<\/head>/i, "")
    .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  return decodeEntities(body.replace(/<[^>]+>/g, "\n"))
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function htmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1]).trim() : "";
}

/** Absolute URLs of every href/src in the page. */
export function extractUrls(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\b(?:href|src)\s*=\s*["']([^"'#]+)["']/gi)) {
    try {
      out.add(new URL(decodeEntities(m[1]), base).toString());
    } catch {}
  }
  return [...out];
}

/** <img> tags with their alt text. */
export function extractImages(html: string, base: string): { url: string; alt: string }[] {
  const out: { url: string; alt: string }[] = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = m[0].match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    const alt = m[0].match(/\balt\s*=\s*["']([^"']*)["']/i)?.[1] ?? "";
    try {
      out.push({ url: new URL(decodeEntities(src), base).toString(), alt: decodeEntities(alt) });
    } catch {}
  }
  return out;
}
