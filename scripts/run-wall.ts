/**
 * Runs the shared Multi-brand wall brief across every Brand in ClickHouse via each Brand's own MCP endpoint,
 * persists exemplary/wall-tiktok.md, and logs a passing brand_police Event in ClickHouse.
 *
 * Usage:
 *   npm run wall:generate                    # all Brands in ClickHouse (via MCP when app is running)
 *   npm run wall:generate -- telli arbio     # specific Brands only
 *   npm run wall:generate -- --offline       # skip HTTP MCP round-trip and use BrandStore directly
 */
import "../src/lib/load-env";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getBrandStore } from "../src/brand-store";
import { appBaseUrl } from "../src/lib/env";
import { loadWallBrand, persistWallOutput, SHARED_WALL_BRIEF, WALL_OUTPUT_PATH } from "../src/lib/wall";

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const requestedBrands = args.filter((a) => !a.startsWith("--"));

const store = getBrandStore();
const baseUrl = appBaseUrl();

async function fetchViaMcp(brand: string): Promise<string[]> {
  const mcpUrl = new URL(`${baseUrl}/api/mcp/${brand}?client=wall-runner`);
  const client = new Client({ name: "wall-runner", version: "0.1.0" });
  const called: string[] = [];

  try {
    await client.connect(new StreamableHTTPClientTransport(mcpUrl));
    const calls: [string, Record<string, unknown>][] = [
      ["get_brand", {}],
      ["get_skill", { channel: "tiktok" }],
      ["get_direction", {}],
      ["get_references", { goal: SHARED_WALL_BRIEF, k: 2 }],
    ];
    for (const [name, toolArgs] of calls) {
      const res = await client.callTool({ name, arguments: toolArgs });
      if (!res.isError) called.push(name);
    }
  } finally {
    await client.close().catch(() => {});
  }
  return called;
}

const available = await store.listBrands();
const targets = requestedBrands.length > 0 ? requestedBrands : available;

if (targets.length === 0) {
  console.log("No Brands found in ClickHouse. Run `npm run seed` first.");
  await store.close();
  process.exit(0);
}

console.log(`Multi-brand wall brief: "${SHARED_WALL_BRIEF}"`);
console.log(`Targets: ${targets.join(", ")} (${offline ? "offline BrandStore mode" : `MCP @ ${baseUrl}`})\n`);

for (const brand of targets) {
  const entry = await loadWallBrand(store, brand, { baseUrl });
  if (!entry) {
    console.log(`- ${brand}: skipped (not found in ClickHouse)`);
    continue;
  }

  let mcpToolsUsed: string[] = [];
  if (!offline) {
    try {
      mcpToolsUsed = await fetchViaMcp(brand);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [warn] MCP endpoint ${baseUrl}/api/mcp/${brand} unreachable (${msg}); continuing from BrandStore.`);
    }
  }

  const saved = await persistWallOutput(store, entry, {
    client: "wall-runner",
    mcpToolsUsed,
  });

  console.log(
    `- ${entry.displayName} (${brand}): wrote ${WALL_OUTPUT_PATH} v${saved.version} | "${entry.characterLine}" | brand-police ${saved.score}/100 (${saved.verdict})${mcpToolsUsed.length ? ` | MCP: ${mcpToolsUsed.join(", ")}` : ""}`,
  );
}

await store.close();
