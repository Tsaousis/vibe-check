/**
 * Imports Notion pages and databases readable with NOTION_TOKEN into a Brand home.
 *   npm run notion -- <brand> <notion-url-or-id>... [--record <name>] [--replay <name>]
 * --record saves the live API responses to fixtures/recordings/notion/<name>.json; --replay uses one instead of the API
 * (with --replay and no URLs, the recording's own targets are read, e.g. `npm run notion -- halden --replay halden`).
 */
import "../src/lib/load-env";
import { getLlm } from "../src/ai";
import { createBrandStore } from "../src/brand-store";
import { importNotionWorkspace } from "../src/brand-service/notion";
import { fetchNotionWorkspace, type NotionOptions } from "../src/connectors/notion";
import { loadNotionRecording, recordingNotionFetch, replayNotionFetch } from "../src/connectors/notion-recording";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const [, value] = args.splice(i, 2);
  if (value === undefined || value.startsWith("--")) {
    console.error(`${name} needs a value`);
    process.exit(1);
  }
  return value;
};
const record = flag("--record");
const replay = flag("--replay");
const [brand, ...urls] = args;
const recording = replay ? await loadNotionRecording(replay) : null;
const targets = urls.length ? urls : (recording?.targets ?? []);
if (!brand || !targets.length) {
  console.error("usage: npm run notion -- <brand> <notion-url-or-id>... [--record <name>] [--replay <name>]");
  process.exit(1);
}

const recorder = record ? recordingNotionFetch() : null;
const opts: NotionOptions = {};
if (recording) Object.assign(opts, { fetch: replayNotionFetch(recording), token: "replay" });
if (recorder) opts.fetch = recorder.fetch;

const store = createBrandStore();
try {
  const ws = await fetchNotionWorkspace(targets, opts, (m) => console.log(m));
  for await (const ev of importNotionWorkspace({ store, llm: getLlm() }, brand, ws)) {
    if (ev.type === "file") console.log(`wrote ${ev.path} v${ev.version}`);
    else if (ev.type === "log" || ev.type === "error") console.log(ev.message);
  }
  if (recorder) console.log(`recorded ${await recorder.save(record!, targets)}`);
} finally {
  await store.close();
}
