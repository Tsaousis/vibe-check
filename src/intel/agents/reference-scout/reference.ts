import type { BrandStore } from "@/intel/brand-store";
import { extractRules, formatSourceTag, parseFile, serializeFile } from "@/intel/markdown";
import type { BrandId, SourceTag } from "@/intel/types";

export const REFERENCE_KINDS = ["brand", "post", "campaign", "book", "film", "philosophy", "typographer"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

export const REFERENCES_DIR = "references/";

/** A Reference File's content: what the Brand borrows from, how much, where, and what to avoid. */
export interface Reference {
  name: string;
  kind: ReferenceKind;
  /** 0..1, how much the Reference may influence output within its scope. */
  weight: number;
  /** Where it applies, e.g. `tiktok.hook`, `visual.palette`, `copy.tone`, or `*`. */
  scope: string[];
  borrow: string[];
  avoid: string[];
  link?: string;
  /** Tag every Borrow / Avoid Rule is sourced to; defaults to `ref:<link host or name>`. */
  source?: SourceTag;
  confidence?: number;
}

export interface StoredReference extends Reference {
  path: string;
}

const HOW_TO_USE = "A Reference. Borrow only what is listed, within the scope and in proportion to the weight. Brand Rules always win.";

export function isReferenceKind(k: unknown): k is ReferenceKind {
  return typeof k === "string" && (REFERENCE_KINDS as readonly string[]).includes(k);
}

export function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "reference"
  );
}

export function referencePath(name: string): string {
  return `${REFERENCES_DIR}${slugify(name)}.md`;
}

export function referenceSource(ref: Pick<Reference, "link" | "name" | "source">): SourceTag {
  if (ref.source) return ref.source;
  if (ref.link) {
    try {
      return { kind: "ref", detail: new URL(ref.link).hostname.replace(/^www\./, "") };
    } catch {
      /* not a URL: fall through to the name */
    }
  }
  return { kind: "ref", detail: ref.name };
}

/** Throws on anything a human or the scout could get wrong; returns a cleaned copy. */
export function validateReference(ref: Reference): Reference {
  const name = ref.name?.trim();
  if (!name) throw new Error("Reference needs a name");
  if (!isReferenceKind(ref.kind)) throw new Error(`Reference kind must be one of ${REFERENCE_KINDS.join(", ")}`);
  if (typeof ref.weight !== "number" || !(ref.weight >= 0 && ref.weight <= 1)) throw new Error("Reference weight must be between 0 and 1");
  const clean = (xs: string[] | undefined) => (xs ?? []).map((x) => x.trim()).filter(Boolean);
  const scope = clean(ref.scope).map((s) => s.toLowerCase());
  const borrow = clean(ref.borrow);
  if (!scope.length) throw new Error("Reference needs at least one scope (use * for everywhere)");
  if (!borrow.length) throw new Error("Reference needs at least one thing to borrow");
  return { ...ref, name, scope, borrow, avoid: clean(ref.avoid) };
}

export function serializeReference(input: Reference, now: Date = new Date()): string {
  const ref = validateReference(input);
  const tag = formatSourceTag(referenceSource(ref));
  const body = [
    `# ${ref.name}`,
    "",
    ...ref.borrow.map((b) => `- Borrow: ${b} ${tag}`),
    ...ref.avoid.map((a) => `- Avoid: ${a} ${tag}`),
    "",
  ].join("\n");
  return serializeFile(
    {
      how_to_use: HOW_TO_USE,
      confidence: ref.confidence ?? 0.6,
      updated: now.toISOString().slice(0, 10),
      kind: ref.kind,
      weight: ref.weight,
      scope: ref.scope,
      ...(ref.link ? { link: ref.link } : {}),
    },
    body,
  );
}

export function parseReference(content: string): Reference {
  const { frontmatter: fm, body } = parseFile(content);
  const rules = extractRules(body);
  const pick = (prefix: string) =>
    rules.filter((r) => r.text.toLowerCase().startsWith(`${prefix}:`)).map((r) => r.text.slice(prefix.length + 1).trim());
  // Also accept "## Borrow" / "## Avoid" sections of sourced bullets (brand-book and seed format).
  const section = (heading: string) => {
    const m = body.match(new RegExp(`^##\\s+${heading}\\s*$([\\s\\S]*?)(?=^#{1,2}\\s|(?![\\s\\S]))`, "im"));
    return m ? extractRules(m[1]).map((r) => r.text) : [];
  };
  const scope = Array.isArray(fm.scope) ? fm.scope.map(String) : typeof fm.scope === "string" ? fm.scope.split(",") : [];
  const weight = Number(fm.weight);
  return {
    name: body.match(/^#\s+(?:Reference:\s*)?(.+)$/m)?.[1].trim() ?? "",
    kind: isReferenceKind(fm.kind) ? fm.kind : "brand",
    weight: Number.isFinite(weight) ? Math.min(1, Math.max(0, weight)) : 0,
    scope: scope.map((s) => s.trim().toLowerCase()).filter(Boolean),
    borrow: [...pick("borrow"), ...section("Borrow")],
    avoid: [...pick("avoid"), ...section("Avoid")],
    ...(typeof fm.link === "string" ? { link: fm.link } : {}),
    ...(rules[0]?.sources[0] ? { source: rules[0].sources[0] } : {}),
    confidence: typeof fm.confidence === "number" ? fm.confidence : undefined,
  };
}

export async function listReferences(store: BrandStore, brand: BrandId): Promise<StoredReference[]> {
  const paths = (await store.listFiles(brand, REFERENCES_DIR)).filter((p) => p.endsWith(".md") && !/readme\.md$/i.test(p));
  const files = await Promise.all(paths.map((p) => store.readFile(brand, p)));
  return files.flatMap((f) => (f && !f.deleted ? [{ path: f.path, ...parseReference(f.content) }] : []));
}
