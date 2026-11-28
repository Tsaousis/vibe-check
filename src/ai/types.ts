/** Model-agnostic interfaces so agents can be tested with recorded fixtures. */

export type ModelTier = "pro" | "flash";

export interface LlmPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export interface LlmRequest {
  /** Stable name for the call, e.g. "onboarding.identity" (fixtures, logs). */
  task?: string;
  tier: ModelTier;
  system?: string;
  /** A plain prompt or multimodal parts. */
  prompt: string | LlmPart[];
  /** Ask the model for JSON output (optionally constrained by a JSON schema). */
  json?: boolean;
  responseSchema?: Record<string, unknown>;
  temperature?: number;
}

export interface Llm {
  generate(req: LlmRequest): Promise<string>;
}

export interface ResearchResult {
  url: string;
  title: string;
  content: string;
  score?: number;
}

export interface ResearchRequest {
  query: string;
  maxResults?: number;
  includeDomains?: string[];
}

export interface Research {
  search(req: ResearchRequest): Promise<ResearchResult[]>;
  /** Crawl/extract a site, starting at url. */
  crawl(req: { url: string; limit?: number; instructions?: string }): Promise<ResearchResult[]>;
}
