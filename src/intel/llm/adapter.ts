import type { Llm as PlatformLlm } from "@/ai";
import type { Llm, LlmRequest } from "./types";

const toPlatform = (req: LlmRequest, json: boolean) => ({
  task: req.task,
  tier: req.tier ?? "flash",
  system: req.system,
  prompt: req.parts,
  json,
  responseSchema: req.schema,
});

/** Run the agents on the platform's Gemini `Llm`. */
export function fromAiLlm(llm: PlatformLlm): Llm {
  return {
    text: (req) => llm.generate(toPlatform(req, false)),
    async json<T>(req: LlmRequest) {
      const raw = await llm.generate(toPlatform(req, true));
      return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
    },
  };
}
