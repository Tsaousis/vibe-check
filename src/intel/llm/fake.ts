import type { Llm, LlmRequest } from "./types";

type Responder = unknown | ((req: LlmRequest) => unknown);

/** Deterministic Llm for tests: answers are keyed by `req.task`. */
export class FakeLlm implements Llm {
  readonly calls: LlmRequest[] = [];

  constructor(private responses: Record<string, Responder> = {}) {}

  set(task: string, response: Responder) {
    this.responses[task] = response;
    return this;
  }

  private answer(req: LlmRequest): unknown {
    this.calls.push(req);
    if (!(req.task in this.responses)) throw new Error(`FakeLlm: no fixture for task "${req.task}"`);
    const r = this.responses[req.task];
    return typeof r === "function" ? (r as (q: LlmRequest) => unknown)(req) : r;
  }

  async text(req: LlmRequest) {
    const a = this.answer(req);
    return typeof a === "string" ? a : JSON.stringify(a);
  }

  async json<T>(req: LlmRequest) {
    const a = this.answer(req);
    return (typeof a === "string" ? JSON.parse(a) : a) as T;
  }
}
