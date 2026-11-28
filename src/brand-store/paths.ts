/** Normalises a Brand home path ("/identity//colors.md" -> "identity/colors.md") and rejects escapes. */
export function normalizePath(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (parts.length === 0 || parts.some((s) => s === "..")) throw new Error(`Invalid path: ${p}`);
  return parts.join("/");
}

export function normalizePrefix(p?: string): string {
  if (!p) return "";
  const parts = p.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (parts.some((s) => s === "..")) throw new Error(`Invalid path: ${p}`);
  return parts.length ? parts.join("/") + "/" : "";
}

export function assertBrandId(brand: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(brand)) throw new Error(`Invalid brand id: ${brand}`);
  return brand;
}
