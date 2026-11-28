import { afterAll, describe, expect, it } from "vitest";
import { recordProposal } from "@/brand-service";
import { buildChanges } from "@/brand-service/propose";
import { withRules } from "@/brand-service/skills";
import { decideEdit } from "@/slack/flow";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());

describe("brand-service", () => {
  it("accepting a Proposal writes a new Version and records the decision", async () => {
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
    await expect(service.accept(brand, proposal.id)).rejects.toThrow(/already accepted/);
    await expect(service.reject(brand, proposal.id)).rejects.toThrow(/already accepted/);
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
  });

  it("rejecting a Proposal changes no File", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });
    const proposal = await recordProposal(store, {
      brand,
      trigger: "studio",
      summary: "x",
      rules: [],
      changes: [{ path: "voice/tone.md", content: "v2" }],
      affectedSkills: [],
      conflictingExemplary: [],
      source: { kind: "studio", detail: "output-1" },
    });
    await service.reject(brand, proposal.id, { reason: "not us" });
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("rejected");
    await expect(service.reject(brand, proposal.id)).rejects.toThrow(/already rejected/);
    expect((await store.readFile(brand, "voice/tone.md"))?.version).toBe(1);
  });

  it("an edited Proposal still replaces the Rule the original replaced", async () => {
    const brand = uniqueBrand();
    const source = { kind: "slack" as const, detail: "@costo 2026-11-28" };
    await store.writeFile({ brand, path: "voice/tone.md", content: "# Tone\n\n## Rules\n\n- Faces are fine with consent. [src: web:x]\n", source: "seed", author: "fixture" });
    const rules = [{ text: "Never show guests' faces.", path: "voice/tone.md", sources: [source] }];
    const replaces = { "Never show guests' faces.": "Faces are fine with consent." };
    const proposal = await recordProposal(store, {
      brand,
      trigger: "slack",
      summary: "No faces",
      rules,
      changes: await buildChanges(store, brand, rules, replaces),
      affectedSkills: [],
      conflictingExemplary: [],
      source,
      context: { replaces },
    });
    await decideEdit(service, brand, proposal, ["Never show guests' faces, not even blurred."], "costo");
    const tone = (await store.readFile(brand, "voice/tone.md"))!.content;
    expect(tone).toContain("Never show guests' faces, not even blurred.");
    expect(tone).not.toContain("Faces are fine with consent.");
    expect((await store.getProposal(brand, proposal.id))?.context?.replaces).toEqual({ "Never show guests' faces, not even blurred.": "Faces are fine with consent." });
  });

  it("Skill rules go before the steps and drop the Rules they replace", () => {
    const skill = "---\nname: x\n---\n\n# Arbio on LinkedIn\n\n1. Write.\n2. Call `brand_police`.\n";
    const once = withRules(skill, ["- Faces are fine with consent. [src: web:x]"]);
    expect(once.indexOf("## Brand rules (always)")).toBeLessThan(once.indexOf("1. Write."));
    expect(once.indexOf("# Arbio on LinkedIn")).toBeLessThan(once.indexOf("## Brand rules (always)"));
    const twice = withRules(once, ["- Never show guests' faces. [src: slack:@costo 2026-11-28]"], ["Faces are fine with consent."]);
    expect(twice).toContain("Never show guests' faces.");
    expect(twice).not.toContain("Faces are fine with consent.");
    expect(twice.match(/## Brand rules/g)).toHaveLength(1);
  });
});
