import "../src/lib/load-env";
import { getBrandService } from "../src/brand-service";
import { getBrandStore } from "../src/brand-store";
import { slackConfig } from "../src/lib/env";

const brand = process.argv[2] || slackConfig().brand;
if (!slackConfig().botToken) {
  console.error("SLACK_BOT_TOKEN must be set (see README, Slack as a Brand Source).");
  process.exit(1);
}
const summary = await getBrandService().syncSlack(brand);
for (const c of summary.channels) console.log(`#${c.name}: ${c.backfilled ? "backfilled" : "synced"}`);
for (const s of summary.skipped) console.log(`#${s.channel}: skipped (${s.reason})`);
console.log(`${summary.records} new Slack records stored for Brand "${brand}" (unreviewed)`);
await getBrandStore().close();
