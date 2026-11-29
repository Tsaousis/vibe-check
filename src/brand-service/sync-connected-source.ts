import { createHash, randomUUID } from "node:crypto";
import type { BrandStore } from "@/brand-store";
import type {
  BrandId,
  Proposal,
  RawSource,
  RawSourceKind,
  SourceRecord,
  SourceSyncError,
  SourceSyncRun,
  SourceSyncStatus,
} from "@/domain";

const MAX_PROPOSALS_PER_SYNC = 10;

export interface ConnectedSourceCursor extends Record<string, unknown> {
  targets: string[];
  recordIds: string[];
  syncedAt: string;
}

export interface ConnectedSourceSyncInput {
  kind: Extract<RawSourceKind, "notion" | "figma" | "canva">;
  targets: string[];
  fetchSources: () => Promise<{ sources: RawSource[]; skipped?: string[] }>;
  propose?: (source: RawSource) => Promise<Proposal | null>;
  now?: () => Date;
}

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);
}

function sourceRecord(source: RawSource, target: string): SourceRecord {
  return {
    brand: source.brand,
    kind: source.kind,
    id: stableId(source.kind, source.url),
    containerId: target,
    containerName: source.kind,
    threadId: "",
    authorId: source.kind,
    authorName: source.kind,
    postedAt: source.fetched_at,
    permalink: source.url,
    text: source.text,
    files: source.assets.map((asset, index) => ({
      id: stableId(source.url, String(index), asset.alt ?? "", asset.contentType ?? ""),
      name: asset.alt ?? `asset-${index + 1}`,
      mimetype: asset.contentType,
      permalink: asset.url,
    })),
    status: "unreviewed",
    fetchedAt: source.fetched_at,
  };
}

function sameRecord(a: SourceRecord, b: SourceRecord): boolean {
  const comparableFiles = (record: SourceRecord) =>
    record.files.map(({ id, name, mimetype }) => ({ id, name, mimetype }));
  return a.text === b.text && JSON.stringify(comparableFiles(a)) === JSON.stringify(comparableFiles(b));
}

export function connectedSourceSyncError(kind: string, error: unknown, now = new Date()): SourceSyncError {
  const message = error instanceof Error ? error.message : String(error);
  const authentication = /token|oauth|unauthorized|forbidden|\b401\b|\b403\b/i.test(message);
  if (authentication) {
    return {
      code: "not_connected",
      message,
      retryable: false,
      action: `Reconnect ${kind} or update its credentials.`,
    };
  }
  return {
    code: "network_error",
    message,
    retryable: true,
    retryAt: new Date(now.getTime() + 60_000).toISOString(),
    action: "Retries automatically on the next sync.",
  };
}

/**
 * Polls one connected provider, appends immutable raw Source Versions, and opens Change Reviews.
 * It never writes Brand Files: accepted reviews remain the only path from changed Sources to Rules.
 */
export async function syncConnectedSource(
  store: BrandStore,
  brand: BrandId,
  input: ConnectedSourceSyncInput,
): Promise<SourceSyncRun> {
  const now = input.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const previous = (await store.readSourceCursor(brand, input.kind)) as ConnectedSourceCursor | null;
  const run: SourceSyncRun = {
    id: randomUUID(),
    brand,
    kind: input.kind,
    status: "ok",
    startedAt,
    finishedAt: startedAt,
    counts: { new: 0, changed: 0, unchanged: 0, skipped: 0, failed: 0 },
    channels: input.targets.map((target) => ({ id: target, name: target, backfilled: !previous })),
    skipped: [],
    failed: [],
    changeReviews: [],
    cursor: previous,
  };
  const finish = async () => {
    run.finishedAt = now().toISOString();
    await store.appendSourceSyncRun(run);
    return run;
  };

  let fetched: { sources: RawSource[]; skipped?: string[] };
  try {
    fetched = await input.fetchSources();
  } catch (error) {
    run.status = "failed";
    run.error = connectedSourceSyncError(input.kind, error, now());
    run.counts.failed = 1;
    run.failed.push({ item: input.kind, error: run.error });
    return finish();
  }

  const records = fetched.sources.map((source) => sourceRecord(source, input.targets[0] ?? input.kind));
  const previousIds = previous?.recordIds ?? [];
  const relevantIds = [...new Set([...records.map((record) => record.id), ...previousIds])];
  const stored = new Map(
    (await store.listSourceRecords(brand, input.kind, { ids: relevantIds })).map((record) => [record.id, record]),
  );
  const fresh = records.filter((record) => !stored.has(record.id));
  const changed = records.filter((record) => stored.has(record.id) && !sameRecord(stored.get(record.id)!, record));
  const currentIds = new Set(records.map((record) => record.id));
  const removed =
    fetched.skipped?.length
      ? []
      : previousIds
          .filter((id) => !currentIds.has(id))
          .flatMap((id) => {
            const prior = stored.get(id);
            if (!prior) return [];
            return [{
              ...prior,
              text: `This ${input.kind} Source was removed or moved. Previous content:\n\n${prior.text}`,
              files: [],
              fetchedAt: new Date(
                Math.max(now().getTime(), new Date(prior.fetchedAt).getTime() + 1),
              ).toISOString(),
            }];
          });
  await store.appendSourceRecords([...fresh, ...changed, ...removed]);

  const cursor: ConnectedSourceCursor = {
    targets: input.targets,
    recordIds: records.map((record) => record.id),
    syncedAt: now().toISOString(),
  };
  await store.saveSourceCursor(brand, input.kind, cursor);

  // The first run establishes a baseline. Only later provider changes become Change Reviews.
  if (previous && input.propose) {
    const changedIds = new Set([...fresh, ...changed].map((record) => record.id));
    const candidates = [
      ...fetched.sources.filter((candidate) => changedIds.has(stableId(candidate.kind, candidate.url))),
      ...removed.map<RawSource>((record) => ({
        brand,
        kind: input.kind,
        url: record.permalink,
        fetched_at: record.fetchedAt,
        text: record.text,
        assets: [],
      })),
    ];
    for (const source of candidates.slice(-MAX_PROPOSALS_PER_SYNC)) {
      try {
        const proposal = await input.propose(source);
        if (proposal) run.changeReviews.push(proposal.id);
      } catch (error) {
        run.failed.push({ item: source.url, error: connectedSourceSyncError(input.kind, error, now()) });
      }
    }
  }

  run.skipped = (fetched.skipped ?? []).map((reason) => ({ channel: input.kind, reason }));
  run.counts = {
    new: fresh.length,
    changed: changed.length + removed.length,
    unchanged: records.length - fresh.length - changed.length,
    skipped: run.skipped.length,
    failed: run.failed.length,
  };
  if (run.failed.length) {
    run.status = "partial";
    run.error = run.failed[0].error;
  }
  run.cursor = cursor;
  return finish();
}

export async function connectedSourceSyncStatus(
  store: BrandStore,
  brand: BrandId,
  kind: Extract<RawSourceKind, "notion" | "figma" | "canva">,
): Promise<SourceSyncStatus> {
  const [[lastRun], [lastOk], cursor] = await Promise.all([
    store.listSourceSyncRuns(brand, kind, { limit: 1 }),
    store.listSourceSyncRuns(brand, kind, { limit: 1, status: ["ok", "partial"] }),
    store.readSourceCursor(brand, kind),
  ]);
  return {
    brand,
    kind,
    state: lastRun?.status ?? "never",
    ...(lastRun ? { lastRun } : {}),
    ...(lastOk ? { lastSuccessAt: lastOk.finishedAt } : {}),
    cursor,
    ...(lastRun?.error?.retryable && lastRun.error.retryAt ? { nextRetryAt: lastRun.error.retryAt } : {}),
  };
}
