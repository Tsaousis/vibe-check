import "../src/lib/load-env";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { inject } from "vitest";
import { createBrandService } from "@/brand-service";
import { createBrandStore, type BrandStore } from "@/brand-store";
import { getLlm, getResearch } from "@/ai";
import { handleMcpRequest } from "@/mcp/http";

process.env.VIBE_RECORDED_FIXTURES = "1";

/** A brand-store on the run's throwaway ClickHouse database and a temp Asset dir. */
export function testStore(): BrandStore {
  return createBrandStore({
    clickhouse: { database: inject("clickhouseDatabase") },
    assetsDir: mkdtempSync(path.join(tmpdir(), "vibe-assets-")),
  });
}

/** brand-service wired to the test store with recorded Gemini/Tavily fixtures. */
export function testService(store: BrandStore) {
  return createBrandService({ store, llm: getLlm(), research: getResearch() });
}

/** Unique Brand id per test so tests never see each other's Files. */
export function uniqueBrand(prefix = "t"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Serves the real MCP request handler over HTTP on a random port. */
export async function startMcpHttpServer(store: BrandStore): Promise<{ url: (brand: string) => URL; close: () => Promise<void> }> {
  const service = testService(store);
  const server: Server = createServer(async (req, res) => {
    const brand = req.url!.split("?")[0].split("/").filter(Boolean).pop()!;
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(`http://localhost${req.url}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
      // @ts-expect-error Node fetch needs duplex for streaming bodies
      duplex: "half",
    });
    const response = await handleMcpRequest(brand, request, { store, service });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) for await (const chunk of response.body) res.write(chunk);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  return {
    url: (brand) => new URL(`http://localhost:${port}/api/mcp/${brand}?client=seam-test`),
    close: () => new Promise((r) => server.close(() => r())),
  };
}
