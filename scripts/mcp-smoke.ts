/**
 * Real MCP client smoke test over HTTP: lists tools and calls the main brand tools.
 * Usage: npm run mcp:smoke -- [mcp-url | brand]   (default $APP_BASE_URL/api/mcp/arbio)
 */
import "../src/lib/load-env";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { appBaseUrl } from "../src/lib/env";

const target = process.argv[2] || "arbio";
const url = new URL(/^https?:\/\//.test(target) ? target : `${appBaseUrl()}/api/mcp/${target}`);
if (!url.searchParams.has("client")) url.searchParams.set("client", "mcp-smoke");

const calls: [string, Record<string, unknown>][] = [
  ["get_brand", {}],
  ["get_skill", { channel: "tiktok" }],
  ["get_direction", {}],
  ["search", { query: "winter video" }],
  ["get_references", { goal: "TikTok about winter stays", k: 2 }],
];

const client = new Client({ name: "mcp-smoke", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(url));
console.log(`Connected to ${url.origin}${url.pathname}`);
console.log(`Instructions:\n${client.getInstructions()}\n`);
console.log(`Tools: ${(await client.listTools()).tools.map((t) => t.name).join(", ")}\n`);
let failed = 0;
for (const [name, args] of calls) {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("");
  if (res.isError) failed++;
  console.log(`--- ${name}(${JSON.stringify(args)})${res.isError ? " ERROR" : ""}\n${text.slice(0, 600)}${text.length > 600 ? "\n[...]" : ""}\n`);
}
await client.close();
process.exit(failed ? 1 : 0);
