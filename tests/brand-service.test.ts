import { afterAll, describe, expect, it } from "vitest";
import { recordProposal } from "@/brand-service";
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
});
