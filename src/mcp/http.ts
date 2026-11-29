import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getBrandService, type BrandService } from "@/brand-service";
import { getBrandStore, type BrandStore } from "@/brand-store";
import { createBrandMcpServer } from "./server";
import { authenticateRequest } from "@/lib/access-control";

/**
 * Handles one MCP request for a Brand over streamable HTTP (stateless: a fresh server
 * and transport per request). Used by the Next.js route and by the seam tests.
 */
export async function handleMcpRequest(
  brand: string,
  req: Request,
  deps: { store?: BrandStore; service?: BrandService } = {},
): Promise<Response> {
  const store = deps.store ?? getBrandStore();
  const service = deps.service ?? getBrandService();

  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(brand) || !(await store.hasBrand(brand))) {
    return Response.json({ jsonrpc: "2.0", error: { code: -32001, message: `Unknown Brand: ${brand}` }, id: null }, { status: 404 });
  }

  const url = new URL(req.url);
  const client = url.searchParams.get("client") || req.headers.get("x-vibe-client") || req.headers.get("user-agent") || "unknown";

  const server = createBrandMcpServer({ brand, store, service, client, principal: authenticateRequest(req) });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // Stateless: JSON responses are complete once handleRequest resolves.
    void transport.close();
    void server.close();
  }
}
