import { useRecordedFixtures } from "@/lib/env";
import { GeminiLlm } from "./gemini";
import { withRecording } from "./recorded";
import { TavilyResearch } from "./tavily";
import type { Llm, Research } from "./types";

export type * from "./types";

/** Gemini, or recorded fixtures when VIBE_RECORDED_FIXTURES=1 (tests). */
export function getLlm(): Llm {
  const live = new GeminiLlm();
  if (!useRecordedFixtures()) return live;
  return { generate: (req) => withRecording("gemini", req, () => live.generate(req)) };
}

/** Tavily, or recorded fixtures when VIBE_RECORDED_FIXTURES=1 (tests). */
export function getResearch(): Research {
  const live = new TavilyResearch();
  if (!useRecordedFixtures()) return live;
  return {
    search: (req) => withRecording("tavily", { op: "search", ...req }, () => live.search(req)),
    crawl: (req) => withRecording("tavily", { op: "crawl", ...req }, () => live.crawl(req)),
  };
}
