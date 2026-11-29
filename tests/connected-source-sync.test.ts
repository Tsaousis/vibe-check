import { afterAll, describe, expect, it } from "vitest";
import type { BrandStore } from "@/brand-store";
import type { Proposal, RawSource } from "@/domain";
import {
  connectedSourceSyncStatus,
  syncConnectedSource,
} from "@/brand-service/sync-connected-source";
import { testStore, uniqueBrand } from "./helpers";

const stores: BrandStore[] = [];
afterAll(async () => Promise.all(stores.map((store) => store.close())));

function source(brand: string, kind: "notion" | "figma" | "canva", text: string, fetchedAt: string): RawSource {
  return {
    brand,
    kind,
    url: `https://example.com/${kind}/brand-source`,
    fetched_at: fetchedAt,
    text,
    assets: [{ url: `https://temporary.example/${Date.now()}.png`, contentType: "image/png", alt: "Preview" }],
  };
}

describe.each(["notion", "figma", "canva"] as const)("continuous %s Source sync", (kind) => {
  it("baselines once, appends changed Source Versions, and opens a Change Review without writing Files", async () => {
    const store = testStore();
    stores.push(store);
    const brand = uniqueBrand(kind);
    let text = "Use warm, plain language.";
    let tick = 0;
    let available = true;
    const proposed: string[] = [];
    const run = () =>
      syncConnectedSource(store, brand, {
        kind,
        targets: ["brand-source"],
        fetchSources: async () => ({
          sources: available
            ? [source(brand, kind, text, `2026-11-29T02:00:0${tick++}.000Z`)]
            : [],
        }),
        propose: async (raw) => {
          proposed.push(raw.text);
          return { id: `${kind}-review` } as Proposal;
        },
        now: () => new Date("2026-11-29T02:00:00.000Z"),
      });

    const baseline = await run();
    expect(baseline.counts).toMatchObject({ new: 1, changed: 0, unchanged: 0 });
    expect(baseline.changeReviews).toEqual([]);
    expect(proposed).toEqual([]);

    const unchanged = await run();
    expect(unchanged.counts).toMatchObject({ new: 0, changed: 0, unchanged: 1 });
    expect(proposed).toEqual([]);

    text = "Never use blue in social creative.";
    const changed = await run();
    expect(changed.counts).toMatchObject({ new: 0, changed: 1, unchanged: 0 });
    expect(changed.changeReviews).toEqual([`${kind}-review`]);
    expect(proposed).toEqual([text]);
    expect(await store.listFiles(brand)).toEqual([]);

    const records = await store.listSourceRecords(brand, kind);
    expect(records).toHaveLength(1);
    expect(records[0].text).toBe(text);

    available = false;
    const removed = await run();
    expect(removed.counts.changed).toBe(1);
    expect(removed.changeReviews).toEqual([`${kind}-review`]);
    const [tombstone] = await store.listSourceRecords(brand, kind);
    expect(tombstone.text).toContain(`This ${kind} Source was removed or moved`);

    const status = await connectedSourceSyncStatus(store, brand, kind);
    expect(status.state).toBe("ok");
    expect(status.lastSuccessAt).toBe(removed.finishedAt);
    expect(status.cursor).toMatchObject({ targets: ["brand-source"] });
  });
});

it("records retryable provider failures without replacing the last checkpoint", async () => {
  const store = testStore();
  stores.push(store);
  const brand = uniqueBrand("sync-error");
  const run = await syncConnectedSource(store, brand, {
    kind: "notion",
    targets: ["brand-source"],
    fetchSources: async () => {
      throw new Error("socket timeout");
    },
    now: () => new Date("2026-11-29T02:00:00.000Z"),
  });
  expect(run.status).toBe("failed");
  expect(run.error).toMatchObject({ code: "network_error", retryable: true });
  expect(await store.readSourceCursor(brand, "notion")).toBeNull();
});
