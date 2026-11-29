import "../src/lib/load-env";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { inject } from "vitest";
import { createBrandService } from "@/brand-service";
import { createBrandStore, type BrandStore } from "@/brand-store";
import { getLlm, getResearch, type Llm } from "@/ai";
import { handleMcpRequest } from "@/mcp/http";

process.env.VIBE_RECORDED_FIXTURES = "1";

/** A brand-store on the run's throwaway ClickHouse database and a temp Asset dir. */
export function testStore(): BrandStore {
  return createBrandStore({
    clickhouse: { database: inject("clickhouseDatabase") },
    assetsDir: mkdtempSync(path.join(tmpdir(), "vibe-assets-")),
  });
}

/** brand-service wired to the test store with recorded Gemini/Tavily fixtures (or the given Llm). */
export function testService(store: BrandStore, llm: Llm = getLlm()) {
  return createBrandService({ store, llm, research: getResearch() });
}

/** An Llm that answers every Curator call with this decision; no Rules means "not taste". */
export function curatorLlm(decision: { rules: { text: string; path: string; replaces?: string }[]; affectedSkills?: string[]; summary?: string }): Llm {
  return {
    async generate() {
      return JSON.stringify({
        isTaste: decision.rules.length > 0,
        reply: "Nothing to add.",
        summary: decision.summary ?? `Add ${decision.rules.length} rule(s)`,
        rules: decision.rules,
        affectedSkills: decision.affectedSkills ?? [],
        conflictingExemplary: [],
      });
    },
  };
}

/** Unique Brand id per test so tests never see each other's Files. */
export function uniqueBrand(prefix = "t"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Serves the real MCP request handler over HTTP on a random port. */
export async function startMcpHttpServer(
  store: BrandStore,
  service = testService(store),
): Promise<{ url: (brand: string) => URL; close: () => Promise<void> }> {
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
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  return {
    url: (brand) => new URL(`http://localhost:${port}/api/mcp/${brand}?client=seam-test`),
    close: () => new Promise((r) => server.close(() => r())),
  };
}
