/**
 * Imports a Figma library into a Brand home (colour/text styles, variables, logo frames).
 *   npm run figma -- <brand> <figma-file-url-or-key> [--record <name>] [--replay <name>] [--logo <nodeId>]...
 * --record saves the live API responses to fixtures/recordings/figma/<name>.json; --replay uses one instead of the API.
 */
import "../src/lib/load-env";
import { createBrandStore } from "../src/brand-store";
import { importFigmaLibrary } from "../src/brand-service/figma";
import { fetchFigmaLibrary, parseFigmaFileKey, type FigmaOptions } from "../src/connectors/figma";
import { loadFigmaRecording, recordingFigmaFetch, replayFigmaFetch } from "../src/connectors/figma-recording";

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
const [record] = flag("--record");
const [replay] = flag("--replay");
const logoNodeIds = flag("--logo");
const [brand, target] = args;
if (!brand || !target) {
  console.error("usage: npm run figma -- <brand> <figma-file-url-or-key> [--record <name>] [--replay <name>] [--logo <nodeId>]");
  process.exit(1);
}

const recorder = record ? recordingFigmaFetch() : null;
const opts: FigmaOptions = { logoNodeIds };
if (replay) Object.assign(opts, { fetch: replayFigmaFetch(await loadFigmaRecording(replay)), token: "replay" });
if (recorder) opts.fetch = recorder.fetch;

const store = createBrandStore();
try {
  const lib = await fetchFigmaLibrary(target, opts, (m) => console.log(m));
  for await (const ev of importFigmaLibrary({ store, fetch: opts.fetch }, brand, lib)) {
    if (ev.type === "file") console.log(`wrote ${ev.path} v${ev.version}`);
    else if (ev.type === "asset") console.log(`asset ${ev.asset.path}`);
    else if (ev.type === "log" || ev.type === "error") console.log(ev.message);
  }
  if (recorder) console.log(`recorded ${await recorder.save(record, parseFigmaFileKey(target))}`);
} finally {
  await store.close();
}
