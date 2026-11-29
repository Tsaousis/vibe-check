import type { BrandStore } from "@/brand-store";
import type { BrandId, RawSource } from "@/domain";
import { slackRecordsToRawSources, syncSlack, type SlackClient, type SlackScope, type SlackSyncCursor } from "@/connectors/slack";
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

/**
 * Reads Slack into the Brand's raw Source records: a full backfill the first time, then only new
 * messages and thread replies since the saved cursor. Records stay unreviewed; nothing becomes a Rule here.
 */
export async function syncSlackSource(
  deps: { store: BrandStore; slack?: SlackClient },
  brand: BrandId,
  input: { scope?: SlackScope; client?: SlackClient; log?: ConnectorLog } = {},
): Promise<SlackSyncSummary> {
  const client = input.client ?? deps.slack;
  if (!client) throw new Error("Slack is not connected: set SLACK_BOT_TOKEN");
  const previous = (await deps.store.readSourceCursor(brand, "slack")) as SlackSyncCursor | null;
  const result = await syncSlack(client, { brand, scope: input.scope ?? slackScopeFromTargets(), cursor: previous, log: input.log });
  await deps.store.appendSourceRecords(result.records);
  await deps.store.saveSourceCursor(brand, "slack", result.cursor);
  return {
    channels: result.channels.map((c) => ({ id: c.id, name: c.name, backfilled: !previous?.channels?.[c.id] })),
    skipped: result.skipped,
    records: result.records.length,
  };
}

/** Every stored Slack record of the given channels, as RawSources for the onboarding compiler. */
export async function slackRawSources(store: BrandStore, brand: BrandId, channelIds: string[]): Promise<RawSource[]> {
  const allowed = new Set(channelIds);
  const records = (await store.listSourceRecords(brand, "slack")).filter((r) => allowed.has(r.containerId));
  return slackRecordsToRawSources(brand, records);
}
