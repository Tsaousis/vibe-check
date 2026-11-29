import type { Llm } from "@/ai";
import type { BrandStore } from "@/brand-store";
import type { BrandId } from "@/domain";
import {
  fetchNotionWorkspace,
  notionRawSources,
  splitNotionTargets,
  type NotionFetch,
  type NotionOptions,
  type NotionWorkspace,
} from "@/connectors/notion";
import { replayAllNotionRecordings } from "@/connectors/notion-recording";
import { notionToken, useRecordedFixtures } from "@/lib/env";
import { compileConnectedSources } from "./compile-sources";
import type { OnboardEvent } from "./types";

export const NOTION_SOURCE = "notion";

export interface NotionImportDeps {
  store: BrandStore;
  llm: Llm;
  fetch?: NotionFetch;
}

/** Sends every readable Notion page through the grounded five-pillar Brand compiler. */
export async function* importNotionWorkspace(
  deps: NotionImportDeps,
  brand: BrandId,
  workspace: NotionWorkspace,
  now = new Date(),
): AsyncGenerator<OnboardEvent> {
  for (const skipped of workspace.skipped) {
    yield { type: "log", message: `Notion: skipped ${skipped}`, source: NOTION_SOURCE };
  }
  if (!workspace.pages.length) {
    yield {
      type: "error",
      message: "Notion: no readable pages (check the URLs; with an internal connection token, share the pages with the connection)",
      source: NOTION_SOURCE,
    };
    yield { type: "done", brand, files: [] };
    return;
  }

  const sources = notionRawSources(brand, workspace, now.toISOString());
  yield { type: "log", message: `Notion: compiling ${sources.length} pages into the five-pillar Brand`, source: NOTION_SOURCE };
  yield* compileConnectedSources(deps, brand, sources, now);
}

/** Connector plus five-pillar compilation for onboarding and `npm run notion`. */
export async function* onboardNotion(
  deps: NotionImportDeps,
  brand: BrandId,
  targets: string | string[],
  options: NotionOptions = {},
): AsyncGenerator<OnboardEvent> {
  const logs: string[] = [];
  let workspace: NotionWorkspace;
  try {
    const offline = !deps.fetch && !options.fetch && !options.token && !notionToken() && useRecordedFixtures();
    const fetch = deps.fetch ?? (offline ? await replayAllNotionRecordings() : undefined);
    workspace = await fetchNotionWorkspace(
      splitNotionTargets(targets),
      { fetch, ...(offline ? { token: "recorded" } : {}), ...options },
      (message) => logs.push(message),
    );
  } catch (error) {
    for (const message of logs) yield { type: "log", message, source: NOTION_SOURCE };
    yield { type: "error", message: (error as Error).message, source: NOTION_SOURCE };
    return;
  }
  for (const message of logs) yield { type: "log", message, source: NOTION_SOURCE };
  yield* importNotionWorkspace(deps, brand, workspace);
}
