export const BRAND_PILLARS = ["dna", "strategy", "identity", "expression", "activation"] as const;
export type BrandPillar = (typeof BRAND_PILLARS)[number];

export const ATOM_KINDS = ["fact", "rule", "example", "relationship"] as const;
export type AtomKind = (typeof ATOM_KINDS)[number];

export const STABILITIES = ["slow", "medium", "fast"] as const;
export type Stability = (typeof STABILITIES)[number];

export interface RelationshipDraft {
  predicate: string;
  target: string;
}

export interface BrandAtomDraft {
  pillar: BrandPillar;
  topic: string;
  kind: AtomKind;
  statement: string;
  value?: string;
  entities: string[];
  relationships: RelationshipDraft[];
  sources: string[];
  confidence: number;
  stability: Stability;
}

export interface AtomExtraction {
  brand_name: string;
  atoms: BrandAtomDraft[];
}

export interface BrandAtom extends BrandAtomDraft {
  id: string;
}

export interface ResolutionGroup {
  atom_ids: string[];
  relation: "same" | "conflict";
  canonical_statement: string;
  reason: string;
}

export interface AtomResolution {
  groups: ResolutionGroup[];
}

export interface AtomVerification {
  verdicts: {
    atom_id: string;
    supported: boolean;
    reason: string;
  }[];
}

const STR = { type: "STRING" };

export const ATOM_EXTRACTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    brand_name: STR,
    atoms: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          pillar: { type: "STRING", enum: [...BRAND_PILLARS] },
          topic: STR,
          kind: { type: "STRING", enum: [...ATOM_KINDS] },
          statement: STR,
          value: STR,
          entities: { type: "ARRAY", items: STR },
          relationships: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { predicate: STR, target: STR },
              required: ["predicate", "target"],
            },
          },
          sources: { type: "ARRAY", items: STR },
          confidence: { type: "NUMBER" },
          stability: { type: "STRING", enum: [...STABILITIES] },
        },
        required: ["pillar", "topic", "kind", "statement", "entities", "relationships", "sources", "confidence", "stability"],
      },
    },
  },
  required: ["brand_name", "atoms"],
};

export const ATOM_RESOLUTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    groups: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          atom_ids: { type: "ARRAY", items: STR },
          relation: { type: "STRING", enum: ["same", "conflict"] },
          canonical_statement: STR,
          reason: STR,
        },
        required: ["atom_ids", "relation", "canonical_statement", "reason"],
      },
    },
  },
  required: ["groups"],
};

export const ATOM_VERIFICATION_SCHEMA = {
  type: "OBJECT",
  properties: {
    verdicts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          atom_id: STR,
          supported: { type: "BOOLEAN" },
          reason: STR,
        },
        required: ["atom_id", "supported", "reason"],
      },
    },
  },
  required: ["verdicts"],
};

export const COMPILER_SYSTEM = {
  extract: `You are the extraction stage of a Brand compiler. Convert raw Brand Sources into small, independently verifiable atoms.
Use exactly five pillars:
- dna: purpose, beliefs, values, personality and enduring Brand principles
- strategy: audience, category, positioning, promise and Brand architecture
- identity: naming and recognizable visual, typography, imagery, motion and sound systems
- expression: voice, messaging, storytelling, composition and Brand behavior
- activation: current campaigns, collaborations, offers and approved executions

Each atom states one fact, Rule, example or relationship. Keep distinct claims separate even when they belong to the same topic.
Copy Source tags exactly from the supplied list. Omit anything without evidence. Never infer a missing value.
Use slow for enduring knowledge, medium for systems that evolve periodically, and fast for current activations.
For relationships, put the subject in entities and use predicate/target for connections such as "targets / enterprise teams".
Website-only evidence should rarely exceed 0.8 confidence.`,
  verify: `You are the grounding verifier of a Brand compiler. Check each candidate atom only against the raw Sources it cites.
Mark supported true only when those Sources explicitly state the claim or directly demonstrate the Rule or example.
Reject invented interpretations, unsupported precision, and claims supported only by a different Source.
Evaluate every supplied atom id exactly once.`,
  resolve: `You are the resolution stage of a Brand compiler. Compare the supplied grounded atoms.
Group only atoms that mean the same thing or directly contradict each other.
Use relation "same" for semantic duplicates and write one faithful canonical statement.
Use relation "conflict" only when both claims cannot be true in the same scope.
Do not group merely related or complementary atoms. Use only atom ids supplied in the input.`,
};
