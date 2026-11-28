import { afterAll, describe, expect, it } from "vitest";
import { createBrandService, recordProposal } from "@/brand-service";
import { getLlm, getResearch } from "@/ai";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());

describe("brand-service", () => {
  it("propose → accept writes a new Version and invokes the skill-regeneration hook", async () => {
    const brand = uniqueBrand();
    await store.writeFile({
      brand,
      path: "identity/imagery.md",
      content: "---\nhow_to_use: Follow for photos.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Imagery\n\n## Rules\n\n- Use natural daylight. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "fixture",
    });
    await store.writeFile({
      brand,
      path: "skills/arbio-tiktok/SKILL.md",
      content: "---\nname: arbio-tiktok\n---\n",
      source: "seed",
      author: "fixture",
    });

    const hooked: string[] = [];
    const hookedService = createBrandService({
      store,
      llm: getLlm(),
      research: getResearch(),
      async onAccept(proposal) {
        hooked.push(...proposal.affectedSkills);
        return proposal.affectedSkills;
      },
    });

    const proposal = await hookedService.propose(brand, "slack", {
      text: "Never show guests' faces",
      source: { kind: "slack", detail: "Anna · #brand" },
      context: { path: "identity/imagery.md" },
    });

    expect(proposal.status).toBe("pending");
    expect(proposal.trigger).toBe("slack");
    expect(proposal.changes).toHaveLength(1);
    expect(proposal.changes[0].baseVersion).toBe(1);
    expect(proposal.affectedSkills).toContain("skills/arbio-tiktok/SKILL.md");
    // Pending Proposal must not mutate the File yet.
    expect((await store.readFile(brand, "identity/imagery.md"))?.version).toBe(1);

    const { written, regeneratedSkills } = await hookedService.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(written.map((v) => v.version)).toEqual([2]);
    expect(regeneratedSkills).toEqual(["skills/arbio-tiktok/SKILL.md"]);
    expect(hooked).toEqual(["skills/arbio-tiktok/SKILL.md"]);

    const updated = await store.readFile(brand, "identity/imagery.md");
    expect(updated?.version).toBe(2);
    expect(updated?.content).toContain("Never show guests' faces [src: slack:Anna · #brand]");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
    await expect(hookedService.accept(brand, proposal.id)).rejects.toThrow(/already accepted/);
  });

  it("propose → accept with Rule edits applies the edited text", async () => {
    const brand = uniqueBrand();
    await store.writeFile({
      brand,
      path: "voice/tone.md",
      content: "---\nupdated: 2026-11-28\n---\n\n# Tone\n\n## Rules\n\n- Plain English. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "fixture",
    });

    const proposal = await service.propose(brand, "studio", {
      text: "Never use exclamation marks",
      source: { kind: "studio", detail: "output-42" },
      context: { path: "voice/tone.md" },
    });

    const { written } = await service.accept(brand, proposal.id, {
      decidedBy: "Head of Brand",
      edits: {
        rules: [{ ...proposal.rules[0], text: "Avoid exclamation marks in headlines" }],
      },
    });

    expect(written[0].version).toBe(2);
    const updated = await store.readFile(brand, "voice/tone.md");
    expect(updated?.content).toContain("Avoid exclamation marks in headlines");
    expect(updated?.content).not.toContain("Never use exclamation marks");
  });

  it("propose → reject leaves the File unchanged and records the rejection", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });

    const proposal = await service.propose(brand, "reference", {
      text: "Write only in lowercase",
      source: { kind: "ref", detail: "aesop" },
      context: { path: "voice/tone.md" },
    });

    const rejected = await service.reject(brand, proposal.id, { decidedBy: "Head of Brand", reason: "not us" });
    expect(rejected.status).toBe("rejected");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("rejected");
    expect((await store.readFile(brand, "voice/tone.md"))?.version).toBe(1);
    expect((await store.readFile(brand, "voice/tone.md"))?.content).toBe("v1");
    await expect(service.reject(brand, proposal.id)).rejects.toThrow(/already rejected/);
  });

  it("accepting a recorded Proposal writes a new Version and records the decision", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });
    const proposal = await recordProposal(store, {
      brand,
      trigger: "slack",
      summary: "Add rule: no faces",
      rules: [{ text: "Never show guests' faces", sources: [{ kind: "slack", detail: "#brand/123" }] }],
      changes: [{ path: "voice/tone.md", content: "v1\n- Never show guests' faces [src: slack:#brand/123]", baseVersion: 1 }],
      affectedSkills: [],
      conflictingExemplary: [],
      source: { kind: "slack", detail: "#brand/123" },
    });
    expect((await store.listProposals(brand, { status: "pending" })).map((p) => p.id)).toEqual([proposal.id]);

    const { written } = await service.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(written.map((v) => v.version)).toEqual([2]);
    expect((await store.readFile(brand, "voice/tone.md"))?.content).toContain("Never show guests' faces");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
  });
});
