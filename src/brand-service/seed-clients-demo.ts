import type { BrandId, RetrievalEvent } from "@/domain";
import type { BrandStore } from "@/brand-store";

export class RetrievalLogNotEmptyError extends Error {
  constructor(brand: BrandId) {
    super(`The Retrieval log of ${brand} already has events; sample sessions only load into an empty log`);
    this.name = "RetrievalLogNotEmptyError";
  }
}

/** Logs a sample Client agent session in one insert, only while the Brand's Retrieval log is still empty. */
export async function seedClientsDemo(
  store: BrandStore,
  brand: BrandId,
  events: (Omit<RetrievalEvent, "ts" | "brand"> & { ts: string })[],
): Promise<number> {
  if ((await store.listEvents(brand, { limit: 1 })).length > 0) throw new RetrievalLogNotEmptyError(brand);
  await store.logEvents(events.map((e) => ({ ...e, brand })));
  return events.length;
}
