import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getBrandStore } from "@/brand-store";
import { appBaseUrl } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ brand: string }> };

/**
 * Checks the Brand's public MCP endpoint (APP_BASE_URL, e.g. the cloudflared tunnel) with a real
 * MCP handshake and tools/list. No tool is called, so nothing is written to the Retrieval log.
 */
export async function GET(_req: Request, { params }: Ctx) {
  const { brand } = await params;
  if (!(await getBrandStore().listBrands()).includes(brand)) {
    return Response.json({ error: `Unknown Brand: ${brand}` }, { status: 404 });
  }

  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;
  const client = new Client({ name: "vibe-check-probe", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { signal: AbortSignal.timeout(8_000) },
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    return Response.json({ ok: true, mcpUrl, tools: tools.map((t) => t.name) });
  } catch (err) {
    return Response.json(
      { ok: false, mcpUrl, error: (err as Error).message || "MCP endpoint unreachable" },
      { status: 502 },
    );
  } finally {
    await client.close().catch(() => {});
  }
}
