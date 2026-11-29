import type { BrandId, RuleSource } from "@/domain";
import type { RawSource as IntelRawSource } from "@/intel/types";
import { onboard as runAgent, readConflicts } from "@/intel/agents/onboarding";
import { formatSourceTag } from "@/intel/markdown";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";
import { slackRawSources, slackScopeFromTargets, syncSlackSource } from "./sync-slack";
import type { OnboardEvent, OnboardOptions } from "./types";

const tagFromKey = (k: string): RuleSource => {
  const i = k.indexOf(":");
  return { kind: k.slice(0, i) as RuleSource["kind"], detail: k.slice(i + 1) };
};

/** Website (+ public socials) onboarding: streams the agent's progress as brand-service OnboardEvents. */
export async function* onboardWebsite(deps: BrandServiceDeps, brand: BrandId, url: string, options: OnboardOptions = {}): AsyncGenerator<OnboardEvent> {
  const intel = intelDeps(deps);
  const extraSources: IntelRawSource[] = [];
  if (options.connectors?.includes("slack")) {
    yield { type: "log", message: "Reading Slack channels, threads and shared files", source: "slack" };
    try {
      const logs: string[] = [];
      const sync = await syncSlackSource(deps, brand, { scope: slackScopeFromTargets(options.targets), log: (m) => logs.push(m) });
      for (const message of logs) yield { type: "log", message, source: "slack" };
      if (sync.status === "failed") throw new Error(`${sync.error?.message ?? "sync failed"}. ${sync.error?.action ?? ""}`.trim());
      for (const f of sync.failed) yield { type: "log", message: `Slack: could not read ${f.item} (${f.error.action})`, source: "slack" };
      const sources = await slackRawSources(deps.store, brand, sync.channels.map((c) => c.id));
      extraSources.push(...sources.map((s) => ({ brand, kind: "slack" as const, url: s.url, fetched_at: s.fetched_at, text: s.text, assets: [] })));
      yield { type: "log", message: `Slack: ${sources.length} conversations from ${sync.channels.length} channels (unreviewed Sources)`, source: "slack" };
    } catch (err) {
      yield { type: "error", message: `Slack skipped: ${err instanceof Error ? err.message : String(err)}`, source: "slack" };
    }
  }
  try {
    const socialNetworks = options.researchChannels
      ? Object.entries(options.researchChannels)
          .filter(([name, selected]) => name !== "website" && selected)
          .map(([name]) => name)
      : undefined;
    for await (const e of runAgent(intel, url, {
      brand,
      research: options.research ?? true,
      socialNetworks,
      extraSources,
    })) {
      if (e.type === "reading") yield { type: "log", message: `Reading ${e.url}`, source: e.kind };
      else if (e.type === "found") yield { type: "log", message: `Found ${e.what}: ${e.value}`, source: formatSourceTag(e.source) };
      else if (e.type === "skipped") yield { type: "log", message: `Skipped ${e.url}: ${e.reason}` };
      else if (e.type === "file") {
        const f = await deps.store.readFile(brand, e.path);
        yield { type: "file", path: e.path, version: f?.version ?? 1 };
      } else if (e.type === "question") {
        const c = (await readConflicts(intel.store, brand)).find((x) => x.id === e.id);
        yield {
          type: "conflict",
          question: {
            id: e.id,
            question: e.question,
            options: (c?.options ?? e.options.map((label) => ({ label, sources: [] as string[] }))).map((o, i) => ({
              id: String(i + 1),
              label: o.label,
              source: o.sources[0] ? tagFromKey(o.sources[0]) : { kind: "web", detail: url },
            })),
            affectedPaths: c ? [c.path] : [],
          },
        };
      } else if (e.type === "done") yield { type: "done", brand, files: e.files };
    }
  } catch (err) {
    yield { type: "error", message: err instanceof Error ? err.message : String(err), source: url };
  }
}
