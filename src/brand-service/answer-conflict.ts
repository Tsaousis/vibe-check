import type { BrandId, FileVersion } from "@/domain";
import { answerConflict as settle, CONFLICTS_PATH } from "@/intel/agents/onboarding";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";
import type { ConflictAnswer } from "./types";

/** Settles a Conflict: the chosen Rule becomes a new Version of its File with a human Source. */
export async function answerConflict(deps: BrandServiceDeps, brand: BrandId, answer: ConflictAnswer, by?: string): Promise<FileVersion[]> {
  const text = answer.optionId ?? answer.text;
  if (!text?.trim()) throw new Error("answerConflict needs an optionId or text");
  const { path } = await settle({ store: intelDeps(deps).store }, { brand, id: answer.questionId, answer: text, by });
  const files = await Promise.all([path, CONFLICTS_PATH].map((p) => deps.store.readFile(brand, p)));
  return files.filter((f): f is FileVersion => !!f);
}
