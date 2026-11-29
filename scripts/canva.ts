/**
 * Imports Canva designs (PNG exports as Assets + exemplary/ Files), brand templates and folder images into a Brand home.
 *   npm run canva -- <brand> [--design <id|url>]... [--query <text>] [--folder <id>]... [--limit <n>] [--no-templates]
 *                            [--record <name>] [--replay <name>]
 * Auth: CANVA_TOKEN, else the token file from `npm run canva:auth` (refreshed automatically).
 * --record saves the live API responses to fixtures/recordings/canva/<name>.json; --replay uses one instead of the API.
 */
import "../src/lib/load-env";
import { getLlm } from "../src/ai";
import { createBrandStore } from "../src/brand-store";
import { importCanvaLibrary } from "../src/brand-service/canva";
import { fetchCanvaLibrary, type CanvaOptions } from "../src/connectors/canva";
import { loadCanvaRecording, recordingCanvaFetch, replayCanvaFetch } from "../src/connectors/canva-recording";

const USAGE =
  "usage: npm run canva -- <brand> [--design <id|url>]... [--query <text>] [--folder <id>]... [--limit <n>] [--no-templates] [--record <name>] [--replay <name>]";
const args = process.argv.slice(2);
const flag = (name: string) => {
  const values: string[] = [];
  for (let i = args.indexOf(name); i !== -1; i = args.indexOf(name, i)) {
    const [, value] = args.splice(i, 2);
    if (value === undefined || value.startsWith("--")) {
      console.error(`${name} needs a value`);
      process.exit(1);
    }
    values.push(value);
  }
  return values;
};
const bool = (name: string) => {
  const i = args.indexOf(name);
  if (i !== -1) args.splice(i, 1);
  return i !== -1;
};
const [record] = flag("--record");
const [replay] = flag("--replay");
const designs = flag("--design");
const [query] = flag("--query");
const folders = flag("--folder");
const [limit] = flag("--limit");
const noTemplates = bool("--no-templates");
const [brand, ...rest] = args;
if (!brand || rest.length) {
  console.error(USAGE);
  process.exit(1);
}

const recorder = record ? recordingCanvaFetch() : null;
const opts: CanvaOptions = { designs, query, folders, brandTemplates: !noTemplates, limit: limit ? Number(limit) : undefined };
if (replay) Object.assign(opts, { fetch: replayCanvaFetch(await loadCanvaRecording(replay)), token: "replay", pollIntervalMs: 0 });
if (recorder) opts.fetch = recorder.fetch;

const store = createBrandStore();
try {
  const lib = await fetchCanvaLibrary(opts, (m) => console.log(m));
  for await (const ev of importCanvaLibrary({ store, llm: getLlm(), fetch: opts.fetch }, brand, lib)) {
    if (ev.type === "file") console.log(`wrote ${ev.path} v${ev.version}`);
    else if (ev.type === "asset") console.log(`asset ${ev.asset.path}`);
    else if (ev.type === "log" || ev.type === "error") console.log(ev.message);
  }
  if (recorder) console.log(`recorded ${await recorder.save(record)}`);
} finally {
  await store.close();
}
