import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedFixtureBrand } from "@/lib/seed";
import { startMcpHttpServer, testStore } from "./helpers";

const store = testStore();
let http: Awaited<ReturnType<typeof startMcpHttpServer>>;
let client: Client;

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  return (result.content as { type: string; text: string }[]).map((c) => c.text).join("");
}

beforeAll(async () => {
  await seedFixtureBrand(store, "arbio");
  http = await startMcpHttpServer(store);
  client = new Client({ name: "seam-test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(http.url("arbio")));
});

afterAll(async () => {
  await client?.close();
  await http?.close();
  await store.close();
});

describe("MCP endpoint", () => {
  it("tells the Client agent to call brand_police", async () => {
    expect(client.getInstructions()).toMatch(/brand_police/);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["ls", "cat"]));
  });

  it("ls lists the Arbio Brand home", async () => {
    const out = textOf(await client.callTool({ name: "ls", arguments: {} })).split("\n");
    expect(out).toEqual(
      expect.arrayContaining(["README.md", "identity/colors.md", "voice/tone.md", "skills/arbio-linkedin/SKILL.md"]),
    );
    const identity = textOf(await client.callTool({ name: "ls", arguments: { path: "identity" } })).split("\n");
    expect(identity.every((p) => p.startsWith("identity/"))).toBe(true);
  });

  it("cat reads a File, and missing Files are errors", async () => {
    const colors = textOf(await client.callTool({ name: "cat", arguments: { path: "identity/colors.md" } }));
    expect(colors).toContain("#DDF299");
    const missing = await client.callTool({ name: "cat", arguments: { path: "nope.md" } });
    expect(missing.isError).toBe(true);
  });

  it("logs every call to the Retrieval log", async () => {
    await client.callTool({ name: "cat", arguments: { path: "README.md" } });
    const events = await store.listEvents("arbio", { tool: "cat" });
    expect(events.some((e) => e.client === "seam-test" && e.resultSummary.startsWith("README.md"))).toBe(true);
  });

  it("returns 404 for an unknown Brand", async () => {
    const res = await fetch(http.url("no-such-brand"), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(404);
  });
});
