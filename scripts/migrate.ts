import "../src/lib/load-env";
import { migrate } from "../src/lib/migrate";
import { clickhouseConfig } from "../src/lib/env";

const cfg = clickhouseConfig();
const applied = await migrate(cfg);
console.log(applied.length ? `Applied ${applied.join(", ")} to ${cfg.database}` : `${cfg.database} is up to date`);
