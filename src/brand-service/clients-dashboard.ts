import type { BrandId, RetrievalEvent } from "@/domain";
import type { BrandStore } from "@/brand-store";
import { buildClientsDashboardData, formatBrandDisplayName, type ClientsDashboardData } from "@/lib/retrieval-stats";

/** How many of the newest Retrieval log events the Clients page aggregates. */
export const CLIENTS_EVENT_LIMIT = 500;

export interface ClientsDashboard {
  brand: BrandId;
  brandName: string;
  dashboard: ClientsDashboardData;
}

/** Loads the Clients page payload (Connected Client agents, Retrieval log, off-brand stats) for a Brand. */
export async function getClientsDashboard(store: BrandStore, brand: BrandId): Promise<ClientsDashboard> {
  const [events, readme] = await Promise.all([
    store.listEvents(brand, { limit: CLIENTS_EVENT_LIMIT + 1 }),
    store.readFile(brand, "README.md"),
  ]);
  const truncated = events.length > CLIENTS_EVENT_LIMIT;
  return {
    brand,
    brandName: formatBrandDisplayName(brand, readme?.content),
    dashboard: buildClientsDashboardData(truncated ? events.slice(0, CLIENTS_EVENT_LIMIT) : events, { truncated }),
  };
}
