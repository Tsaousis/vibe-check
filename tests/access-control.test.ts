import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authenticateRequest, can, requirePermission } from "@/lib/access-control";
import { POST as answerConflict } from "@/app/api/onboard/conflict/route";
import { startMcpHttpServer, testService, testStore, uniqueBrand } from "./helpers";

const remote = (headers: Record<string, string> = {}) =>
  new Request("https://vibe.example/api", {
    headers: { host: "vibe.example", "x-forwarded-host": "vibe.example", ...headers },
  });

describe("role-based access", () => {
  it("keeps unauthenticated remote callers read-only", () => {
    const principal = authenticateRequest(remote());
    expect(principal).toMatchObject({ role: "intern", kind: "guest" });
    expect(can(principal, "brand:read")).toBe(true);
    expect(can(principal, "brand:write")).toBe(false);
    expect(requirePermission(remote(), "skills:write").response?.status).toBe(403);
  });

  it("lets local managers write while juniors and interns remain read-only", () => {
    const local = (role: string) =>
      new Request("http://localhost/api", { headers: { host: "localhost:3000", "x-vibe-demo-role": role } });
    expect(requirePermission(local("manager"), "brand:write").response).toBeUndefined();
    expect(requirePermission(local("manager"), "skills:write").response).toBeUndefined();
    expect(requirePermission(local("junior"), "brand:write").response?.status).toBe(403);
    expect(requirePermission(local("intern"), "skills:write").response?.status).toBe(403);
  });

  it("accepts the loopback forwarding header added by the local Next.js server", () => {
    const request = new Request("http://localhost/api", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-for": "::1",
        "x-vibe-demo-role": "manager",
      },
    });
    expect(requirePermission(request, "brand:write").response).toBeUndefined();
  });

  it("limits manager agents to scopes delegated by their owner", () => {
    const principal = authenticateRequest(
      new Request("http://localhost/api", {
        headers: {
          host: "localhost:3000",
          "x-vibe-demo-role": "manager",
          "x-vibe-principal-kind": "agent",
          "x-vibe-scopes": "brand:write",
        },
      }),
    );
    expect(can(principal, "brand:write")).toBe(true);
    expect(can(principal, "brand:approve")).toBe(false);
    expect(can(principal, "skills:write")).toBe(false);
  });

  it("does not restore full access when every supplied scope is unrecognized", () => {
    const principal = authenticateRequest(
      new Request("http://localhost/api", {
        headers: {
          host: "localhost:3000",
          "x-vibe-demo-role": "manager",
          "x-vibe-scopes": "unknown:scope",
        },
      }),
    );
    expect(principal.scopes).toEqual([]);
    expect(can(principal, "brand:write")).toBe(false);
    expect(can(principal, "brand:approve")).toBe(false);
  });

  it("accepts SSO claims only from the trusted auth proxy", () => {
    const previous = process.env.VIBE_AUTH_PROXY_SECRET;
    process.env.VIBE_AUTH_PROXY_SECRET = "trusted-proxy";
    try {
      const claims = {
        "x-vibe-role": "manager",
        "x-vibe-user-id": "user-7",
        "x-vibe-user-name": "Maya",
      };
      expect(can(authenticateRequest(remote(claims)), "brand:write")).toBe(false);
      const principal = authenticateRequest(remote({ ...claims, "x-vibe-auth-secret": "trusted-proxy" }));
      expect(principal).toMatchObject({ subject: "user-7", name: "Maya", role: "manager" });
      expect(can(principal, "brand:write")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.VIBE_AUTH_PROXY_SECRET;
      else process.env.VIBE_AUTH_PROXY_SECRET = previous;
    }
  });

  it("requires approval scope before resolving a Calibration conflict", async () => {
    const response = await answerConflict(
      new Request("http://localhost/api/onboard/conflict", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "x-vibe-demo-role": "manager",
          "x-vibe-principal-kind": "agent",
          "x-vibe-scopes": "brand:write",
          "content-type": "application/json",
        },
        body: JSON.stringify({ brand: "arbio", questionId: "c1", optionId: "yes" }),
      }),
    );
    expect(response.status).toBe(403);
  });
});

describe("MCP role boundary", () => {
  const store = testStore();
  const brand = uniqueBrand("access");
  let http: Awaited<ReturnType<typeof startMcpHttpServer>>;

  beforeAll(async () => {
    await store.writeFile({ brand, path: "README.md", content: "# Access test", source: "test", author: "test" });
    http = await startMcpHttpServer(store, testService(store));
  });

  afterAll(async () => {
    await http?.close();
    await store.close();
  });

  async function listed(headers: Record<string, string>): Promise<string[]> {
    const client = new Client({ name: "access-test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(http.url(brand), { requestInit: { headers } }));
    try {
      return (await client.listTools()).tools.map((tool) => tool.name);
    } finally {
      await client.close();
    }
  }

  it("does not advertise write tools to juniors", async () => {
    const names = await listed({ "x-vibe-demo-role": "junior" });
    expect(names).toContain("get_brand");
    expect(names).not.toContain("propose_change");
    expect(names).not.toContain("decide_change");
  });

  it("advertises only explicitly delegated write tools to manager agents", async () => {
    const names = await listed({
      "x-vibe-demo-role": "manager",
      "x-vibe-principal-kind": "agent",
      "x-vibe-scopes": "brand:write",
    });
    expect(names).toContain("propose_change");
    expect(names).not.toContain("get_brand");
    expect(names).not.toContain("decide_change");
  });

  it("advertises proposal and approval tools to managers", async () => {
    const names = await listed({ "x-vibe-demo-role": "manager" });
    expect(names).toContain("propose_change");
    expect(names).toContain("decide_change");
  });
});
