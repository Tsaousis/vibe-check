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
for (const f of summary.failed) console.log(`${f.item}: failed (${f.error.code}) ${f.error.action}`);
const { counts } = summary;
console.log(
  `${summary.status}: ${counts.new} new, ${counts.changed} changed, ${counts.unchanged} unchanged, ${counts.skipped} skipped, ${counts.failed} failed; ` +
    `${summary.changeReviews.length} Change reviews opened (Brand "${brand}", records unreviewed)`,
);
if (summary.error) console.error(`${summary.error.code}: ${summary.error.message}. ${summary.error.action}`);
await getBrandStore().close();
if (summary.status === "failed") process.exitCode = 1;
