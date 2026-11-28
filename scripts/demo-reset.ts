import "../src/lib/load-env";
import { clickhouseConfig } from "../src/lib/env";
import { resetDemo } from "../src/lib/demo-reset";

const cfg = clickhouseConfig();
console.log(`Resetting demo state in ClickHouse database ${cfg.database} (all existing Brands are dropped)`);
for (const { brand, files, assets } of await resetDemo()) console.log(`${brand}: ${files} Files, ${assets} Assets`);
console.log("Done: telli + Arbio pre-built, Qontext absent (onboard it live).");
