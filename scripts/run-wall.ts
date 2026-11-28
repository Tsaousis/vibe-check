/**
 * Read-only check of the Multi-brand wall: for each Brand, calls its own MCP endpoint with the shared brief
 * and prints what the wall would show. Writes nothing; Exemplary work only lands through an accepted Proposal,
 * and Verdicts only come from real brand_police calls.
 *
 * Usage:
 *   npm run wall:preview                    # all Brands in ClickHouse (via MCP when the app is running)
 *   npm run wall:preview -- telli arbio     # specific Brands only
 *   npm run wall:preview -- --offline       # skip the MCP round-trip and read BrandStore directly
 */
import "../src/lib/load-env";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getBrandStore } from "../src/brand-store";
import { assertBrandId } from "../src/brand-store/paths";
import { appBaseUrl } from "../src/lib/env";
import { loadWallBrand, SHARED_WALL_BRIEF } from "../src/lib/wall";

interface McpToolResult {
  tool: string;
  ok: boolean;
  text: string;
}

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const requestedBrands = args.filter((a) => !a.startsWith("--"));

const invalid = requestedBrands.filter((b) => {
  try {
    assertBrandId(b);
    return false;
  } catch {
    return true;
  }
});
if (invalid.length > 0) {
  console.error(`Invalid Brand id(s): ${invalid.join(", ")} (lowercase letters, digits and dashes only).`);
  process.exit(1);
}

const baseUrl = appBaseUrl().replace(/\/$/, "");

function resultText(res: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = Array.isArray(res.content) ? res.content : [];
  return content
    .map((c) => (c && typeof c === "object" && "text" in c && typeof c.text === "string" ? c.text : ""))
    .join("\n")
    .trim();
}

async function fetchViaMcp(brand: string): Promise<McpToolResult[]> {
  const mcpUrl = new URL(`${baseUrl}/api/mcp/${encodeURIComponent(brand)}`);
  mcpUrl.searchParams.set("client", "wall-runner");
  const client = new Client({ name: "wall-runner", version: "0.1.0" });
  const results: McpToolResult[] = [];

  try {
    await client.connect(new StreamableHTTPClientTransport(mcpUrl));
    const calls: [string, Record<string, unknown>][] = [
      ["get_brand", {}],
      ["get_skill", { channel: "tiktok" }],
      ["get_direction", {}],
      ["get_references", { goal: SHARED_WALL_BRIEF, k: 2 }],
    ];
    for (const [tool, toolArgs] of calls) {
      try {
        const res = await client.callTool({ name: tool, arguments: toolArgs });
        results.push({ tool, ok: !res.isError, text: resultText(res) });
      } catch (err) {
        results.push({ tool, ok: false, text: err instanceof Error ? err.message : String(err) });
      }
    }
  } finally {
    await client.close().catch(() => {});
  }
  return results;
}

const store = getBrandStore();
try {
  const available = await store.listBrands();
  const targets = requestedBrands.length > 0 ? requestedBrands : available;

  if (targets.length === 0) {
    console.log("No Brands found in ClickHouse. Run `npm run seed` first.");
  } else {
    console.log(`Multi-brand wall brief: "${SHARED_WALL_BRIEF}"`);
    console.log(`Targets: ${targets.join(", ")} (${offline ? "offline BrandStore mode" : `MCP @ ${baseUrl}`})\n`);
  }

  for (const brand of targets) {
    const entry = await loadWallBrand(store, brand, { baseUrl });
    if (!entry) {
      console.log(`- ${brand}: skipped (not found in ClickHouse)`);
      continue;
    }

    const verdict = entry.verdict
      ? `brand-police ${entry.verdict.score}/100 (${entry.verdict.verdict})`
      : "brand-police: not checked yet";
    console.log(`- ${entry.displayName} (${brand}): "${entry.characterLine}" | ${entry.pacing.label} | ${verdict}`);

    if (offline) continue;
    try {
      for (const r of await fetchViaMcp(brand)) {
        const preview = r.text.split(/\r?\n/).find((l) => l.trim()) ?? "";
        console.log(`    ${r.ok ? "ok " : "err"} ${r.tool}: ${r.text.length} chars${preview ? ` | ${preview.slice(0, 100)}` : ""}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`    [warn] MCP endpoint ${baseUrl}/api/mcp/${brand} unreachable (${msg}).`);
    }
  }
} finally {
  await store.close();
}
