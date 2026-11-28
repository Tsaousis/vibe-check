/**
 * Prints the latest Retrieval log Events (ClickHouse `events` table) for a Brand.
 * Usage: npm run events -- [brand] [limit]
 */
import "../src/lib/load-env";
import { getBrandStore } from "../src/brand-store";

const [brand = "arbio", limitArg = "20"] = process.argv.slice(2);
const limit = Number(limitArg);
if (!Number.isInteger(limit) || limit < 1) {
  console.error(`limit must be a positive integer, got "${limitArg}"`);
  process.exit(1);
}
const store = getBrandStore();
const events = await store.listEvents(brand, { limit });
console.table(events.map((e) => ({ ts: e.ts, client: e.client, tool: e.tool, args: JSON.stringify(e.args), result: e.resultSummary, score: e.score })));
await store.close();
