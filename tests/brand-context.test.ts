import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVAL_PATH } from "@/brand-service";
import { GRAPH_PATH, type BrandAtom, type BrandGraph } from "@/intel/agents/onboarding";
import { serializeFile } from "@/intel/markdown";
import { startMcpHttpServer, testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
const GENERATED_AT = "2026-11-29T00:00:00.000Z";

const atom = (id: string, overrides: Partial<BrandAtom>): BrandAtom => ({
  id,
  pillar: "dna",
  topic: "purpose",
  kind: "fact",
  statement: "Make complex work feel simple.",
  entities: [],
  relationships: [],
  sources: ["web:example.com/about"],
  confidence: 0.8,
  stability: "slow",
  ...overrides,
});

const ATOMS: BrandAtom[] = [
  atom("a-purpose", {}),
  atom("a-navy", { pillar: "identity", topic: "colors", kind: "rule", statement: "Use deep navy as the primary Brand color.", value: "#112233", sources: ["css:example.com"], confidence: 0.9, stability: "medium" }),
  atom("a-lime", { pillar: "identity", topic: "colors", kind: "fact", statement: "Lime appears as an accent color.", value: "#DDF299", sources: ["css:example.com"], confidence: 0.6 }),
  atom("a-inter", { pillar: "identity", topic: "typography", kind: "rule", statement: "Use Inter for functional copy.", value: "Inter", sources: ["css:example.com"] }),
  atom("a-voice", { pillar: "expression", topic: "voice", kind: "rule", statement: "Write short, warm sentences without jargon.", sources: ["web:example.com", "instagram:@example"], confidence: 0.7, stability: "medium" }),
  atom("a-atlas", { pillar: "activation", topic: "campaigns", kind: "example", statement: "Launch the Atlas campaign this spring.", entities: ["Atlas"], sources: ["web:example.com/atlas"], stability: "fast" }),
  atom("a-faces", { pillar: "expression", topic: "imagery", kind: "rule", statement: "Show guests' faces in every photo.", sources: ["instagram:@example"] }),
  ...Array.from({ length: 25 }, (_, i) =>
    atom(`a-color-${String(i).padStart(2, "0")}`, { pillar: "identity", topic: "colors", kind: "fact", statement: `Secondary color swatch ${i}.`, confidence: 0.5 }),
  ),
];

async function seedBrand(approval?: Record<string, unknown> | "graph-version") {
  const brand = uniqueBrand("ctx");
  const graph: BrandGraph = { version: 1, brand, brand_name: "Example", generated_at: GENERATED_AT, atoms: ATOMS };
  const written = await store.writeFile({ brand, path: GRAPH_PATH, content: JSON.stringify(graph), source: "test", author: "test" });
  const marker =
    approval === "graph-version"
      ? { status: "approved", approved_at: "2026-11-29T01:00:00.000Z", approved_by: "costas", graph_version: written.version }
      : approval;
  if (marker) await store.writeFile({ brand, path: APPROVAL_PATH, content: JSON.stringify(marker), source: "test", author: "test" });
  return brand;
}

afterAll(async () => {
  await store.close();
});

describe("brand-service.brandContext", () => {
  it("excludes everything until the Brand graph is approved", async () => {
    const missing = await seedBrand();
    const pending = await seedBrand({ status: "pending", approved_at: "x", approved_by: "costas", graph_version: 1 });
    const stale = await seedBrand({ status: "approved", approved_at: "x", approved_by: "costas", graph_version: 99 });
    const noId = await seedBrand({ status: "approved", approved_at: "x", approved_by: "costas" });
    for (const brand of [missing, pending, stale, noId]) {
      const ctx = await service.brandContext(brand, "brand colors", { log: false });
      expect(ctx.approved).toBe(false);
      expect(ctx.atoms).toEqual([]);
    }
    expect((await service.brandContext(stale, "colors", { log: false })).reason).toMatch(/does not match/);
  });

  it("returns task-relevant atoms, Rules first, deterministically", async () => {
    const brand = await seedBrand({ status: "approved", approved_at: "x", approved_by: "costas", graph_generated_at: GENERATED_AT });
    const ctx = await service.brandContext(brand, "Instagram caption voice: short sentences", { log: false });
    expect(ctx.approved).toBe(true);
    expect(ctx.atoms[0].id).toBe("a-voice");
    expect(ctx.atoms.map((a) => a.id)).not.toContain("a-purpose");
    expect(ctx.atoms.map((a) => a.id)).not.toContain("a-navy");
    const colors = await service.brandContext(brand, "colors", { limit: 3, log: false });
    expect(colors.atoms.map((a) => a.id)).toEqual(["a-navy", "a-lime", "a-color-00"]);
    expect((await service.brandContext(brand, "colors", { limit: 3, log: false })).atoms).toEqual(colors.atoms);
    expect((await service.brandContext(brand, "quantum zebra", { log: false })).atoms).toEqual([]);
  });

  it("enforces a compact default and maximum limit", async () => {
    const brand = await seedBrand("graph-version");
    const def = await service.brandContext(brand, "color", { log: false });
    expect(def.atoms).toHaveLength(8);
    expect(def.total).toBe(27);
    expect((await service.brandContext(brand, "color", { limit: 500, log: false })).atoms).toHaveLength(20);
    expect((await service.brandContext(brand, "color", { limit: 0, log: false })).atoms).toHaveLength(1);
  });

  it("includes Sources, Confidence and pillar/path context", async () => {
    const brand = await seedBrand("graph-version");
    const [voice] = (await service.brandContext(brand, "voice", { limit: 1, log: false })).atoms;
    expect(voice).toMatchObject({
      pillar: "expression",
      topic: "voice",
      kind: "rule",
      path: "expression/voice.md",
      confidence: 0.7,
      sources: [{ kind: "web", detail: "example.com" }, { kind: "instagram", detail: "@example" }],
    });
    const [navy] = (await service.brandContext(brand, "primary color", { limit: 1, pillars: ["identity"], log: false })).atoms;
    expect(navy).toMatchObject({ id: "a-navy", value: "#112233", path: "identity/colors.md", sources: [{ kind: "css", detail: "example.com" }] });
  });

  it("leaves out atoms in an open Conflict", async () => {
    const brand = await seedBrand("graph-version");
    const conflicts = [
      { id: "c-1", topic: "imagery", path: "expression/imagery.md", question: "Faces?", status: "open", options: [{ label: "Faces", rule: "Show guests' faces in every photo.", sources: ["instagram:@example"] }] },
    ];
    await store.writeFile({ brand, path: "conflicts.md", content: serializeFile({ how_to_use: "Open Conflicts.", confidence: 1, updated: "2026-11-29", conflicts }, "# Conflicts\n"), source: "test", author: "test" });
    expect((await service.brandContext(brand, "guests faces photo", { log: false })).atoms).toEqual([]);
  });

  it("logs each retrieval to the Retrieval log", async () => {
    const brand = await seedBrand("graph-version");
    await service.brandContext(brand, "voice", { limit: 2, client: "web-test" });
    const unapproved = await seedBrand();
    await service.brandContext(unapproved, "voice", { client: "web-test" });
    const [event] = await store.listEvents(brand, { tool: "get_brand_context" });
    expect(event).toMatchObject({ client: "web-test", args: { task: "voice", limit: 2 } });
    expect(event.resultSummary).toMatch(/^1\/1 atoms, graph v1: a-voice$/);
    const [excluded] = await store.listEvents(unapproved, { tool: "get_brand_context" });
    expect(excluded.resultSummary).toBe("excluded: Brand is not approved");
  });
});

describe("MCP get_brand_context", () => {
  let http: Awaited<ReturnType<typeof startMcpHttpServer>>;
  let client: Client;
  let brand: string;

  beforeAll(async () => {
    brand = await seedBrand("graph-version");
    http = await startMcpHttpServer(store, service);
    const url = http.url(brand);
    url.searchParams.set("client", "ctx-test");
    client = new Client({ name: "ctx-test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(url));
  });

  afterAll(async () => {
    await client?.close();
    await http?.close();
  });

  it("returns sourced atoms and logs the call once", async () => {
    const res = await client.callTool({ name: "get_brand_context", arguments: { task: "typography font", limit: 2 } });
    const out = (res.content as { text: string }[]).map((c) => c.text).join("");
    expect(res.isError).toBeFalsy();
    expect(out).toContain("Use Inter for functional copy.");
    expect(out).toContain("identity/typography in identity/typography.md");
    expect(out).toContain("sources: css:example.com");
    expect(out).toMatch(/brand_police/);
    const events = (await store.listEvents(brand, { tool: "get_brand_context" })).filter((e) => e.client === "ctx-test");
    expect(events).toHaveLength(1);
    expect(events[0].resultSummary).toContain("a-inter");
  });
});
