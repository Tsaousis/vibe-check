import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedFixtureBrand } from "@/lib/seed";
import type { Llm } from "@/ai";
import { curatorLlm, startMcpHttpServer, testService, testStore } from "./helpers";

const store = testStore();
const CLIENT = `vib9-${Date.now().toString(36)}`;
let http: Awaited<ReturnType<typeof startMcpHttpServer>>;

/** Curator stand-in for propose_change: no taste for small talk, one tone Rule otherwise. */
const curatorPrompts: string[] = [];
const curator: Llm = {
  generate(req) {
    const prompt = String(req.prompt);
    curatorPrompts.push(prompt);
    const rules = prompt.includes("lunch at noon?") ? [] : [{ text: "Never mention competitor hotels by name.", path: "voice/tone.md" }];
    return curatorLlm({ rules, summary: "Add rule: no competitor names" }).generate(req);
  },
};
let client: Client;

type CallResult = Awaited<ReturnType<Client["callTool"]>>;
const textOf = (r: CallResult) => (r.content as { type: string; text: string }[]).map((c) => c.text).join("");

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  return { res, out: textOf(res) };
}

async function eventsFor(tool: string) {
  return (await store.listEvents("arbio", { tool, limit: 1000 })).filter((e) => e.client === CLIENT);
}

beforeAll(async () => {
  await seedFixtureBrand(store, "arbio");
  http = await startMcpHttpServer(store, testService(store, curator));
  const url = http.url("arbio");
  url.searchParams.set("client", CLIENT);
  client = new Client({ name: "seam-test-vib9", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url));
});

afterAll(async () => {
  await client?.close();
  await http?.close();
  await store.close();
});

describe("MCP brand tools (Arbio fixture)", () => {
  it("exposes every brand tool and tells agents to read the Brand and call brand_police", async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "ls",
        "cat",
        "grep",
        "search",
        "get_brand",
        "list_skills",
        "get_skill",
        "get_direction",
        "get_references",
        "brand_police",
        "propose_change",
        "brand_police",
      ]),
    );
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/get_brand/);
    expect(instructions).toMatch(/get_skill/);
    expect(instructions).toMatch(/call brand_police/);
  });

  it("get_brand returns colour tokens, typography, voice and sourced top Rules", async () => {
    const { res, out } = await call("get_brand");
    expect(res.isError).toBeFalsy();
    expect(out).toContain("AI in the background. People in the foreground.");
    expect(out).toContain("Arbio Lime #DDF299");
    expect(out).toContain("Haas Grotesk Display");
    expect(out).toMatch(/No hype words/);
    expect(out).toMatch(/## Top Rules\n- .+\(identity\/|voice\//);
    expect(out).toContain("arbio-tiktok");
    expect(out).toMatch(/brand_police/);
    const { out: few } = await call("get_brand", { max_rules: 2 });
    expect(few.split("## Top Rules\n")[1].split("\n\n")[0].split("\n")).toHaveLength(2);
  });

  it("get_skill returns the channel Skill and ends with the brand_police instruction", async () => {
    for (const channel of ["tiktok", "linkedin", "instagram"]) {
      const { res, out } = await call("get_skill", { channel });
      expect(res.isError).toBeFalsy();
      expect(out).toContain(`name: arbio-${channel}`);
      expect(out.trimEnd().split("\n").pop()).toMatch(new RegExp(`call brand_police with kind "${channel}"`));
    }
    const { out } = await call("get_skill", { channel: "tiktok" });
    expect(out).toContain("9:16");
    const bad = await client.callTool({ name: "get_skill", arguments: { channel: "myspace" } });
    expect(bad.isError).toBe(true);
  });

  it("lists workflow Skills and loads one by workflow", async () => {
    const { res, out } = await call("list_skills");
    expect(res.isError).toBeFalsy();
    expect(out).toContain("social/create-tiktok");
    expect(out).toContain("[generated;");

    const loaded = await call("get_skill", { workflow: "social/create-tiktok" });
    expect(loaded.res.isError).toBeFalsy();
    expect(loaded.out).toContain("name: arbio-tiktok");
  });

  it("get_direction returns what the Brand is pushing now", async () => {
    const { res, out } = await call("get_direction");
    expect(res.isError).toBeFalsy();
    expect(out).toContain("Winter stays");
    expect(out).toContain("direction/now.md");
  });

  it("get_references ranks by weight and goal fit, and k limits the result", async () => {
    const { out: imagery } = await call("get_references", { goal: "Instagram imagery of a calm apartment", k: 1 });
    expect(imagery).toContain("Airbnb");
    expect(imagery).not.toContain("Aesop");
    const { out: video } = await call("get_references", { goal: "slow video pacing for TikTok", k: 1 });
    expect(video).toContain("Aesop");
    const { out: both } = await call("get_references", { goal: "anything" });
    expect(both).toContain("Airbnb");
    expect(both).toContain("Aesop");
    expect(both).toMatch(/Rules always win/);
    const { out: winter } = await call("get_references", { goal: "hygge winter mood", k: 1 });
    expect(winter).toContain("Hygge");
  });

  it("search ranks Files by keywords", async () => {
    const { out } = await call("search", { query: "lime accent" });
    expect(out.split("\n")[0]).toContain("identity/colors.md");
    const { out: none } = await call("search", { query: "zzzqqq" });
    expect(none).toMatch(/No Files match/);
  });

  it("grep finds lines with path and line number, optionally under a directory", async () => {
    const { out } = await call("grep", { pattern: "#ddf299" });
    expect(out).toMatch(/^identity\/colors\.md:\d+: .*#DDF299/m);
    const { out: voice } = await call("grep", { pattern: "never", path: "voice" });
    expect(voice.split("\n").every((l) => l.startsWith("voice/"))).toBe(true);
  });

  it("records exactly one Retrieval log Event per call, with client, args and a result summary", async () => {
    const tools: [string, Record<string, unknown>][] = [
      ["get_brand", {}],
      ["get_skill", { channel: "tiktok" }],
      ["get_direction", {}],
      ["get_references", { goal: "winter video", k: 2 }],
      ["search", { query: "logo" }],
      ["grep", { pattern: "Inter" }],
    ];
    for (const [tool, args] of tools) {
      const before = (await eventsFor(tool)).length;
      await call(tool, args);
      const after = await eventsFor(tool);
      expect(after.length, tool).toBe(before + 1);
      const ev = after[0];
      expect(ev).toMatchObject({ brand: "arbio", client: CLIENT, tool, args });
      expect(ev.resultSummary.length).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(ev.ts))).toBe(false);
    }
    expect((await eventsFor("get_skill"))[0].resultSummary).toBe("skills/arbio-tiktok/SKILL.md v1");
  });

  it("propose_change creates a pending Proposal without editing the File; accepting updates MCP cat", async () => {
    const beforeCat = (await call("cat", { path: "voice/tone.md" })).out;
    expect(beforeCat).not.toContain("Never mention competitor hotels");

    const { res, out } = await call("propose_change", {
      path: "voice/tone.md",
      change: "Never mention competitor hotels by name.",
      reason: "Keep focus on Arbio's own hospitality",
      source: "human:Head of Brand",
    });
    expect(res.isError).toBeFalsy();
    expect(out).toMatch(/status: pending/);

    const idMatch = out.match(/Proposal ([0-9a-f-]+) created/i);
    expect(idMatch).toBeTruthy();
    const proposalId = idMatch![1];

    // Still unchanged over MCP cat until a human approves.
    expect((await call("cat", { path: "voice/tone.md" })).out).toBe(beforeCat);

    const pending = await store.getProposal("arbio", proposalId);
    expect(pending?.status).toBe("pending");
    expect(pending?.trigger).toBe("client_agent");

    // Approving writes a new Version immediately visible over MCP cat.
    const service = testService(store);
    await service.accept("arbio", proposalId, { decidedBy: "Head of Brand" });
    const afterCat = (await call("cat", { path: "voice/tone.md" })).out;
    expect(afterCat).toContain("Never mention competitor hotels by name.");

    expect(curatorPrompts.at(-1)).toContain("addressed to Vibe Check directly");

    // Retrieval log recorded the propose_change call.
    const logged = await eventsFor("propose_change");
    expect(logged.length).toBeGreaterThanOrEqual(1);
    expect(logged[0].resultSummary).toContain(proposalId);
  });

  it("propose_change reports when the Curator finds no Rule instead of failing", async () => {
    const { res, out } = await call("propose_change", { path: "voice/tone.md", change: "lunch at noon?", reason: "hungry" });
    expect(res.isError).toBeFalsy();
    expect(out).toMatch(/No Proposal created/);
  });
});
