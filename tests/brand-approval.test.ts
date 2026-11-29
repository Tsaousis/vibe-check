import { afterAll, describe, expect, it } from "vitest";
import type { Llm } from "@/ai";
import { getResearch } from "@/ai";
import { APPROVAL_PATH, ApprovalError, BRAND_GRAPH_PATH, createBrandService, type SkillWriter } from "@/brand-service";
import { renderConflicts, type Conflict } from "@/intel/agents/onboarding/conflicts";
import { GET, POST } from "@/app/api/brands/[brand]/approval/route";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());

const noLlm: Llm = {
  async generate() {
    throw new Error("model unavailable");
  },
};

function recordingWriter(fail?: string) {
  const calls: { brand: string; skills: string[]; source: string }[] = [];
  const writer: SkillWriter = {
    async regenerate(brand, skills, ctx) {
      calls.push({ brand, skills, source: ctx.source });
      if (fail) throw new Error(fail);
      return [await store.writeFile({ brand, path: skills[0], content: `# Skill from ${ctx.source}\n`, source: ctx.source, author: ctx.author })];
    },
  };
  return { writer, calls };
}

const serviceWith = (skillWriter?: SkillWriter, llm: Llm = noLlm) => createBrandService({ store, llm, research: getResearch(), skillWriter });

async function writeGraph(brand: string, generatedAt: string) {
  return store.writeFile({
    brand,
    path: BRAND_GRAPH_PATH,
    content: `${JSON.stringify({ version: 1, brand, brand_name: "Example", generated_at: generatedAt, atoms: [] })}\n`,
    source: "onboarding:brand-compiler",
    author: "brand-compiler",
  });
}

const openConflict: Conflict = {
  id: "c1",
  topic: "Energy",
  path: "voice/tone.md",
  question: "Calm or loud?",
  options: [
    { label: "Calm", rule: "Write with calm confidence.", sources: ["web:example.com"] },
    { label: "Loud", rule: "Write loud.", sources: ["instagram:example"] },
  ],
  status: "open",
};

async function writeConflicts(brand: string, conflicts: Conflict[]) {
  await store.writeFile({ brand, path: "conflicts.md", content: renderConflicts(conflicts, "2026-11-29"), source: "onboarding", author: "onboarding" });
}

describe("brand-service.approve", () => {
  it("refuses a Brand without a Brand graph", async () => {
    const { writer, calls } = recordingWriter();
    const err = await serviceWith(writer).approve(uniqueBrand("appr")).catch((e) => e);
    expect(err).toBeInstanceOf(ApprovalError);
    expect(err.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("is blocked while a Conflict is open, then persists the approval and generates every Skill", async () => {
    const brand = uniqueBrand("appr");
    const graph = await writeGraph(brand, "2026-11-29T10:00:00Z");
    await writeConflicts(brand, [openConflict]);
    const { writer, calls } = recordingWriter();
    const service = serviceWith(writer);

    const blocked = await service.approve(brand).catch((e) => e);
    expect(blocked).toBeInstanceOf(ApprovalError);
    expect(blocked.status).toBe(409);
    expect(blocked.message).toContain("c1");
    expect(await store.fileHistory(brand, APPROVAL_PATH)).toEqual([]);
    expect(calls).toEqual([]);

    await service.answerConflict(brand, { questionId: "c1", optionId: "Calm" });
    const result = await service.approve(brand, { approvedBy: "Anna" });

    expect(result.reused).toBe(false);
    expect(result.approval).toMatchObject({
      status: "approved",
      approved_by: "Anna",
      version: 1,
      graph_version: graph.version,
      graph_generated_at: "2026-11-29T10:00:00Z",
    });
    expect(result.skills).toEqual({ status: "generated", paths: [`skills/${brand}-tiktok/SKILL.md`] });
    expect(calls).toEqual([
      {
        brand,
        source: "approval:v1",
        skills: ["tiktok", "linkedin", "instagram"].map((c) => `skills/${brand}-${c}/SKILL.md`),
      },
    ]);

    const stored = await store.readFile(brand, APPROVAL_PATH);
    const { version: _version, ...record } = result.approval;
    expect(JSON.parse(stored!.content)).toEqual(record);
    expect(Date.parse(record.approved_at)).not.toBeNaN();
    expect((await service.brandContext(brand, "tone", { log: false })).approved).toBe(true);
  });

  it("appends a new approval Version only for a new Brand graph generation", async () => {
    const brand = uniqueBrand("appr");
    await writeGraph(brand, "2026-11-29T10:00:00Z");
    const { writer, calls } = recordingWriter();
    const service = serviceWith(writer);

    const first = await service.approve(brand);
    const again = await service.approve(brand);
    expect(again.reused).toBe(true);
    expect(again.approval).toEqual(first.approval);
    expect(await store.fileHistory(brand, APPROVAL_PATH)).toHaveLength(1);
    expect(calls).toHaveLength(2);

    const regenerated = await writeGraph(brand, "2026-11-30T10:00:00Z");
    const second = await service.approve(brand);
    expect(second.reused).toBe(false);
    expect(second.approval.version).toBe(2);
    expect(second.approval.graph_version).toBe(regenerated.version);
    expect(await store.fileHistory(brand, APPROVAL_PATH)).toHaveLength(2);
    expect(JSON.parse((await store.readFile(brand, APPROVAL_PATH, 1))!.content).graph_version).toBe(first.approval.graph_version);
  });

  it("keeps the approval but reports a Skill writer failure", async () => {
    const brand = uniqueBrand("appr");
    await writeGraph(brand, "2026-11-29T10:00:00Z");
    const result = await serviceWith(recordingWriter("Gemini quota exceeded").writer).approve(brand);
    expect(result.skills).toEqual({ status: "failed", error: "Gemini quota exceeded" });
    expect(result.approval.version).toBe(1);
    expect(await store.readFile(brand, APPROVAL_PATH)).not.toBeNull();
  });

  it("does not hide a model failure behind the rule-section fallback", async () => {
    const brand = uniqueBrand("appr");
    await writeGraph(brand, "2026-11-29T10:00:00Z");
    const result = await serviceWith(undefined, noLlm).approve(brand);
    expect(result.skills.status).toBe("failed");
    expect(await store.listFiles(brand, { prefix: "skills/" })).toEqual([]);
  });
});

describe("approval route", () => {
  const g = globalThis as unknown as { __vibeBrandStore?: unknown; __vibeBrandService?: unknown };
  const local = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api", {
      method,
      headers: { host: "localhost:3000", "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const params = (brand: string) => ({ params: Promise.resolve({ brand }) });

  it("reports open Conflicts, refuses approval with 409, then approves once settled", async () => {
    const brand = uniqueBrand("appr");
    const { writer } = recordingWriter();
    g.__vibeBrandStore = store;
    g.__vibeBrandService = serviceWith(writer);
    await writeGraph(brand, "2026-11-29T10:00:00Z");
    await writeConflicts(brand, [openConflict]);

    const before = await (await GET(local("GET"), params(brand))).json();
    expect(before).toMatchObject({ approved: false, approval: null, openConflicts: [{ id: "c1", question: "Calm or loud?" }] });

    const blocked = await POST(local("POST", {}), params(brand));
    expect(blocked.status).toBe(409);

    await writeConflicts(brand, [{ ...openConflict, status: "resolved", answer: "Calm" }]);
    const denied = await POST(local("POST", { approvedBy: "Anna" }, { "x-vibe-demo-role": "junior" }), params(brand));
    expect(denied.status).toBe(403);
    const ok = await POST(
      local("POST", { approvedBy: "Spoofed name" }, { "x-vibe-demo-role": "manager", "x-vibe-user-name": "Anna" }),
      params(brand),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ approval: { status: "approved", approved_by: "Anna", version: 1 }, skills: { status: "generated" } });

    const after = await (await GET(local("GET"), params(brand))).json();
    expect(after).toMatchObject({ approved: true, openConflicts: [], approval: { version: 1 } });
  });

  it("refuses tunnelled writes and invalid Brands", async () => {
    expect((await POST(local("POST", {}, { "cf-ray": "1" }), params("example"))).status).toBe(403);
    expect((await POST(local("POST", {}), params("Bad Brand"))).status).toBe(404);
  });
});
