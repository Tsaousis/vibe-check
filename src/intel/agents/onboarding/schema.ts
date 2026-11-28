// Shapes the onboarding agent asks Gemini for. Files are rendered from these deterministically,
// so frontmatter, Confidence and `[src: ...]` tags are guaranteed by code, not by the model.

export interface RuleDraft {
  text: string;
  /** Source tags exactly as offered in the prompt, e.g. "web:qontext.ai/about". */
  sources: string[];
  /** Exact colour hex (colors) or font family (typography) the Rule is about, when there is one. */
  value?: string;
}

export interface FileDraft {
  how_to_use: string;
  confidence: number;
  summary: string;
  rules: RuleDraft[];
}

export interface IdentityDraft {
  logo: FileDraft;
  colors: FileDraft;
  typography: FileDraft;
  imagery: FileDraft;
  motion: FileDraft;
}

export interface VoiceDraft {
  tone: FileDraft;
  values: FileDraft;
  vocabulary: FileDraft;
}

export interface DirectionDraft {
  name: string;
  tagline: string;
  readme: FileDraft;
  now: FileDraft;
}

export interface ConflictOptionDraft {
  label: string;
  rule: string;
  sources: string[];
}

export interface ConflictDraft {
  topic: string;
  /** Brand home File the settled Rule belongs in, e.g. "identity/imagery.md". */
  path: string;
  question: string;
  options: ConflictOptionDraft[];
}

export interface ConflictsDraft {
  conflicts: ConflictDraft[];
}

const STR = { type: "STRING" };
const RULE = {
  type: "OBJECT",
  properties: { text: STR, sources: { type: "ARRAY", items: STR }, value: STR },
  required: ["text", "sources"],
};
const FILE = {
  type: "OBJECT",
  properties: { how_to_use: STR, confidence: { type: "NUMBER" }, summary: STR, rules: { type: "ARRAY", items: RULE } },
  required: ["how_to_use", "confidence", "summary", "rules"],
};
const obj = (keys: string[], extra: Record<string, unknown> = {}) => ({
  type: "OBJECT",
  properties: { ...Object.fromEntries(keys.map((k) => [k, FILE])), ...extra },
  required: [...keys, ...Object.keys(extra)],
});

export const IDENTITY_SCHEMA = obj(["logo", "colors", "typography", "imagery", "motion"]);
export const VOICE_SCHEMA = obj(["tone", "values", "vocabulary"]);
export const DIRECTION_SCHEMA = obj(["readme", "now"], { name: STR, tagline: STR });
export const CONFLICTS_SCHEMA = {
  type: "OBJECT",
  properties: {
    conflicts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          topic: STR,
          path: STR,
          question: STR,
          options: {
            type: "ARRAY",
            items: { type: "OBJECT", properties: { label: STR, rule: STR, sources: { type: "ARRAY", items: STR } }, required: ["label", "rule", "sources"] },
          },
        },
        required: ["topic", "path", "question", "options"],
      },
    },
  },
  required: ["conflicts"],
};

const COMMON = `You are Vibe Check's onboarding agent. You turn raw Sources about one Brand into Rules for its Brand home, which AI agents read before making anything public.
- A Rule is one short, concrete, checkable statement of how the Brand does or doesn't do something ("Headlines in sentence case", "Primary text colour \`#1F232B\`").
- Every Rule must cite one or more Source tags copied exactly from the "Source tags" list. Never invent a tag. If you can't cite it, leave it out.
- Only state what the Sources show. Separate intentional choices (repeated, prominent, design tokens) from accidents (one-offs, framework defaults).
- confidence is 0..1: how sure you are these Rules reflect intentional choices. Website-only evidence rarely deserves more than 0.8.
- how_to_use is one or two sentences telling an agent how to apply the File.
- summary is one short paragraph for humans.`;

export const SYSTEM = {
  identity: `${COMMON}
Write the identity Files: logo (how to use the logo Assets listed), colors (palette roles; every colour Rule names one exact hex from the extracted palette in backticks and sets value to it), typography (families, roles and casing; set value to the exact family name from the extracted fonts), imagery (photo/illustration style, subjects, what to avoid) and motion (durations, easing, how things move).`,
  voice: `${COMMON}
Write the voice Files: tone (how the Brand sounds, sentence length, person, formality), values (what it stands for, as Rules agents must respect) and vocabulary (words and phrases to use, words to avoid, product names and how to write them).`,
  direction: `${COMMON}
Write the Brand name, a one-line tagline in the Brand's own words, the README File (what the company does, for whom, and the most important things a new joiner or agent must know) and the direction "now" File (what the company is pushing right now: launches, hiring, focus markets, campaigns).`,
  conflicts: `${COMMON}
Find Conflicts: places where Sources disagree about the same Rule (e.g. Instagram shows faces but the website never does; two pages use different names or tones; the palette has two competing accents). Return at most three, the ones where a human answer matters most for content agents make. Each has a question a head of brand can answer in one tap, 2-3 options (each a Rule with its Source tags) and the Brand home path the settled Rule belongs in. Return an empty list if Sources agree.`,
};
