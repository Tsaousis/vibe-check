import { describe, expect, it } from "vitest";
import { InMemoryBrandStore } from "@/intel/brand-store";
import { FakeLlm } from "@/intel/llm";
import type { LlmRequest } from "@/intel/llm";
import { extractRules, parseFile } from "@/intel/markdown";
import type { SourceTag } from "@/intel/types";
import { compileBrand, type BrandGraph } from "./compiler";
import type { AtomExtraction, AtomResolution, BrandAtomDraft } from "./compiler-schema";
import type { Grounding } from "./render";

const source = (detail: string): SourceTag => ({ kind: "web", detail });
const grounding: Grounding = {
  tags: new Map([
    ["web:example.com", source("example.com")],
    ["web:example.com/about", source("example.com/about")],
    ["css:example.com", { kind: "css", detail: "example.com" }],
  ]),
  palette: [{ hex: "#112233", count: 8, token: true }],
  fonts: [{ family: "Inter", count: 10 }],
};

const atom = (overrides: Partial<BrandAtomDraft>): BrandAtomDraft => ({
  pillar: "dna",
  topic: "purpose",
  kind: "fact",
  statement: "Make complex work feel simple.",
  entities: ["Example"],
  relationships: [],
  sources: ["web:example.com/about"],
  confidence: 0.8,
  stability: "slow",
  ...overrides,
});

const extraction = (activation = "Launch the Atlas campaign this spring."): AtomExtraction => ({
  brand_name: "Example",
  atoms: [
    atom({}),
    atom({ statement: "Make complex work feel simple" }),
    atom({
      pillar: "strategy",
      topic: "positioning",
      statement: "Position the Brand as the simplest operating system for creative teams.",
      relationships: [{ predicate: "serves", target: "creative teams" }],
    }),
    atom({
      pillar: "identity",
      topic: "colours",
      kind: "rule",
      statement: "Use deep navy as the primary Brand color.",
      value: "#112233",
      sources: ["css:example.com"],
      stability: "medium",
    }),
    atom({
      pillar: "identity",
      topic: "typography",
      kind: "rule",
      statement: "Use Inter for functional copy.",
      value: "Inter",
      sources: ["css:example.com"],
      stability: "medium",
    }),
    atom({
      pillar: "identity",
      topic: "colors",
      kind: "rule",
      statement: "Use hot pink as the primary Brand color.",
      value: "#FF00AA",
      sources: ["css:example.com"],
      stability: "medium",
    }),
    atom({
      pillar: "expression",
      topic: "tone of voice",
      kind: "rule",
      statement: "Write with calm confidence.",
      sources: ["web:example.com"],
      stability: "medium",
    }),
    atom({
      pillar: "expression",
      topic: "voice",
      kind: "rule",
      statement: "Write with loud, confrontational energy.",
      sources: ["web:example.com/about"],
      stability: "medium",
    }),
    atom({
      pillar: "activation",
      topic: "campaign",
      kind: "example",
      statement: activation,
      sources: ["web:example.com"],
      stability: "fast",
    }),
    atom({ statement: "Invented claim that the Brand is the global market leader.", sources: ["web:example.com"] }),
    atom({ statement: "This unsupported claim must disappear.", sources: ["web:made-up.example"] }),
  ],
});

function resolver(req: LlmRequest): AtomResolution {
  const atoms = JSON.parse((req.parts[0] as { text: string }).text) as { id: string; statement: string }[];
  const purpose = atoms.filter((item) => item.statement.toLowerCase().startsWith("make complex work feel simple"));
  const voices = atoms.filter((item) => item.statement.includes("calm confidence") || item.statement.includes("confrontational"));
  return {
    groups: [
      {
        atom_ids: purpose.map((item) => item.id),
        relation: "same",
        canonical_statement: "Make complex work feel simple.",
        reason: "Same purpose with punctuation variation.",
      },
      {
        atom_ids: voices.map((item) => item.id),
        relation: "conflict",
        canonical_statement: "The Sources disagree about tone.",
        reason: "Calm and confrontational are incompatible defaults.",
      },
    ],
  };
}

function llm(result: AtomExtraction) {
  return new FakeLlm({
    "onboarding.atoms": result,
    "onboarding.verify": (req: LlmRequest) => {
      const text = (req.parts.at(-1) as { text: string }).text;
      const candidates = JSON.parse(text.slice(text.indexOf("["))) as { id: string; statement: string }[];
      return {
        verdicts: candidates.map((candidate) => ({
          atom_id: candidate.id,
          supported: !candidate.statement.startsWith("Invented"),
          reason: candidate.statement.startsWith("Invented") ? "The cited Source does not support this." : "Directly supported.",
        })),
      };
    },
    "onboarding.resolve": resolver,
  });
}

describe("five-pillar Brand compiler", () => {
  it("grounds atoms, deduplicates meaning, preserves conflicts and adapts Files", async () => {
    const store = new InMemoryBrandStore();
    const result = await compileBrand({
      store,
      llm: llm(extraction()),
      brand: "example",
      grounding,
      parts: [{ text: "recorded Sources" }],
      updated: "2026-11-29",
      generatedAt: "2026-11-29T10:00:00Z",
    });

    expect([...result.files.keys()]).toEqual(
      expect.arrayContaining([
        "README.md",
        "dna/README.md",
        "strategy/README.md",
        "identity/README.md",
        "identity/colors.md",
        "identity/typography.md",
        "expression/README.md",
        "activation/README.md",
        ".system/brand-graph.json",
      ]),
    );
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].options.map((option) => option.label)).toEqual(
      expect.arrayContaining(["Write with calm confidence.", "Write with loud, confrontational energy."]),
    );

    const dna = (await store.readFile("example", "dna/README.md"))!.content;
    expect(extractRules(parseFile(dna).body).filter((rule) => rule.text.includes("complex work"))).toHaveLength(1);
    const colors = (await store.readFile("example", "identity/colors.md"))!.content;
    expect(colors).toContain("#112233");
    expect(colors).not.toContain("#FF00AA");
    expect(dna).not.toContain("unsupported claim");
    expect(dna).not.toContain("global market leader");

    const graph = JSON.parse((await store.readFile("example", ".system/brand-graph.json"))!.content) as BrandGraph;
    expect(graph.atoms.some((entry) => entry.relationships.some((relationship) => relationship.target === "creative teams"))).toBe(true);
  });

  it("writes new Versions only for pillars whose grounded knowledge changed", async () => {
    const store = new InMemoryBrandStore();
    const base = {
      store,
      brand: "example",
      grounding,
      parts: [{ text: "recorded Sources" }],
      updated: "2026-11-29",
    };

    await compileBrand({ ...base, llm: llm(extraction()), generatedAt: "2026-11-29T10:00:00Z" });
    const identityBefore = await store.history("example", "identity/colors.md");
    const activationBefore = await store.history("example", "activation/README.md");

    await compileBrand({
      ...base,
      llm: llm(extraction("Launch the Atlas campaign across Europe this spring.")),
      generatedAt: "2026-11-29T10:05:00Z",
    });

    expect(await store.history("example", "identity/colors.md")).toHaveLength(identityBefore.length);
    expect(await store.history("example", "activation/README.md")).toHaveLength(activationBefore.length + 1);
    expect((await store.readFile("example", "activation/README.md"))!.content).toContain("across Europe");
  });
});
