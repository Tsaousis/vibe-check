export type LlmTier = "pro" | "flash";

export type LlmPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface LlmRequest {
  /** Stable name used to look up recorded fixtures, e.g. "onboarding.identity". */
  task: string;
  tier?: LlmTier;
  system?: string;
  parts: LlmPart[];
  /** JSON schema (OpenAPI subset, as Gemini's responseSchema) when a JSON answer is wanted. */
  schema?: Record<string, unknown>;
}

/** Thin seam over Gemini so agents can be tested offline with recorded fixtures. */
export interface Llm {
  text(req: LlmRequest): Promise<string>;
  json<T>(req: LlmRequest): Promise<T>;
}
