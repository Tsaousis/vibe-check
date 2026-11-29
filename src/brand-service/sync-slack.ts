import type { BrandStore } from "@/brand-store";
import { randomUUID } from "node:crypto";
import type { BrandId, Proposal, RawSource, SourceRecord, SourceSyncRun, SourceSyncStatus } from "@/domain";
import {
  slackRecordsToRawSources,
  slackSyncError,
  syncSlack,
  type SlackClient,
  type SlackScope,
  type SlackSyncCursor,
  type SlackSyncResult,
} from "@/connectors/slack";
import type { ConnectorLog } from "@/connectors/types";
import { slackSourceConfig } from "@/lib/env";
import type { SlackSyncSummary } from "./types";

/** Onboarding targets: `slack` = channels to read (default: env scope), `slackExclude` = channels to leave out. */
export function slackScopeFromTargets(targets: Record<string, string> = {}): SlackScope {
  const env = slackSourceConfig();
  const list = (v?: string) => (v ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  const include = list(targets.slack);
  return { include: include.length ? include : env.include, exclude: [...env.exclude, ...list(targets.slackExclude)] };
}

const MAX_PROPOSALS_PER_SYNC = 10;

const sameRecord = (a: SourceRecord, b: SourceRecord) =>
  a.text === b.text && JSON.stringify(a.files) === JSON.stringify(b.files) && a.authorName === b.authorName;

/**
 * Reads Slack into the Brand's raw Source records: a full backfill the first time, then only new
 * messages and thread replies since the saved cursor. Records stay unreviewed; nothing becomes a Rule here.
 * With `propose`, conversations with new activity go to the Curator, which opens Proposals for Change review.
 * Every run is appended to `source_sync_runs` and returned; it never throws on Slack errors.
 */
export async function syncSlackSource(
  deps: { store: BrandStore; slack?: SlackClient },
  brand: BrandId,
  input: {
    scope?: SlackScope;
    client?: SlackClient;
    log?: ConnectorLog;
    propose?: (source: RawSource) => Promise<Proposal | null>;
    now?: () => Date;
  } = {},
): Promise<SlackSyncSummary> {
  const now = input.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const previous = (await deps.store.readSourceCursor(brand, "slack")) as SlackSyncCursor | null;
  const run: SourceSyncRun = {
    id: randomUUID(),
    brand,
    kind: "slack",
    status: "ok",
    startedAt,
    finishedAt: startedAt,
    counts: { new: 0, changed: 0, unchanged: 0, skipped: 0, failed: 0 },
    channels: [],
    skipped: [],
    failed: [],
    changeReviews: [],
    cursor: previous,
  };
  const finish = async () => {
    run.finishedAt = now().toISOString();
    await deps.store.appendSourceSyncRun(run);
    return run;
  };
  const client = input.client ?? deps.slack;
  let result: SlackSyncResult;
  try {
    if (!client) throw new Error("Slack is not connected: set SLACK_BOT_TOKEN");
    result = await syncSlack(client, { brand, scope: input.scope ?? slackScopeFromTargets(), cursor: previous, log: input.log, now });
  } catch (err) {
    run.status = "failed";
    run.error = slackSyncError(err, now());
    return finish();
  }

  const stored = new Map((await deps.store.listSourceRecords(brand, "slack", { ids: result.records.map((r) => r.id) })).map((r) => [r.id, r]));
  const fresh = result.records.filter((r) => !stored.has(r.id));
  const changed = result.records.filter((r) => stored.has(r.id) && !sameRecord(stored.get(r.id)!, r));
  await deps.store.appendSourceRecords([...fresh, ...changed]);
  await deps.store.saveSourceCursor(brand, "slack", result.cursor);

  if (input.propose && fresh.length + changed.length > 0) {
    for (const source of slackRecordsToRawSources(brand, [...fresh, ...changed]).slice(-MAX_PROPOSALS_PER_SYNC)) {
      try {
        const proposal = await input.propose(source);
        if (proposal) run.changeReviews.push(proposal.id);
      } catch (err) {
        result.failed.push({ item: `Proposal for ${source.url}`, error: slackSyncError(err, now()) });
      }
    }
  }

  run.channels = result.channels.map((c) => ({ id: c.id, name: c.name, backfilled: !previous?.channels?.[c.id] }));
  run.skipped = result.skipped;
  run.failed = result.failed;
  run.cursor = result.cursor;
  run.counts = {
    new: fresh.length,
    changed: changed.length,
    unchanged: result.records.length - fresh.length - changed.length,
    skipped: result.skipped.length,
    failed: result.failed.length,
  };
  if (result.failed.length) {
    run.status = result.channels.length || result.failed.every((f) => !f.item.startsWith("#")) ? "partial" : "failed";
    run.error = result.failed.find((f) => !f.error.retryable)?.error ?? result.failed[0].error;
  }
  return finish();
}

/** Last run, last successful sync, checkpoint and retry time of the Brand's Slack Source. */
export async function slackSyncStatus(deps: { store: BrandStore }, brand: BrandId): Promise<SourceSyncStatus> {
  const [[lastRun], [lastOk], cursor] = await Promise.all([
    deps.store.listSourceSyncRuns(brand, "slack", { limit: 1 }),
    deps.store.listSourceSyncRuns(brand, "slack", { limit: 1, status: ["ok", "partial"] }),
    deps.store.readSourceCursor(brand, "slack"),
  ]);
  const retryAt = lastRun?.error?.retryable ? lastRun.error.retryAt : undefined;
  return {
    brand,
    kind: "slack",
    state: lastRun?.status ?? "never",
    ...(lastRun ? { lastRun } : {}),
    ...(lastOk ? { lastSuccessAt: lastOk.finishedAt } : {}),
    cursor,
    ...(retryAt ? { nextRetryAt: retryAt } : {}),
  };
}

/** Every stored Slack record of the given channels, as RawSources for the onboarding compiler. */
export async function slackRawSources(store: BrandStore, brand: BrandId, channelIds: string[]): Promise<RawSource[]> {
  const allowed = new Set(channelIds);
  const records = (await store.listSourceRecords(brand, "slack")).filter((r) => allowed.has(r.containerId));
  return slackRecordsToRawSources(brand, records);
}
