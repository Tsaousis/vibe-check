import { brandPoliceInstruction } from "../brand-context";
import { defineTool, errorText, text } from "../types";

export const getDirectionTool = defineTool({
  name: "get_direction",
  title: "Get the Brand's current direction",
  description: "What the Brand is doing and pushing right now (direction/*.md), so content is timely.",
  inputSchema: {},
  async handler(_args, { brand, store }) {
    const entries = (await store.listFiles(brand, { prefix: "direction" })).filter((e) => e.path.endsWith(".md"));
    entries.sort((a, b) => (a.path === "direction/now.md" ? -1 : b.path === "direction/now.md" ? 1 : a.path.localeCompare(b.path)));
    const files = (await Promise.all(entries.map((e) => store.readFile(brand, e.path)))).filter((f) => !!f);
    if (!files.length) return { result: errorText(`${brand} has no direction Files yet.`), summary: "no direction" };
    const body = files.map((f) => `<!-- ${f.path} v${f.version} -->\n${f.content.trimEnd()}`).join("\n\n");
    return { result: text(`${body}\n\n---\n${brandPoliceInstruction()}`), summary: files.map((f) => `${f.path} v${f.version}`).join(", ") };
  },
});
