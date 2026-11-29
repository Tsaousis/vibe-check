import "../src/lib/load-env";
import { getBrandService } from "../src/brand-service";
import { getBrandStore } from "../src/brand-store";
import { slackConfig, slackSourceConfig } from "../src/lib/env";
import { createSlackBot } from "../src/slack/bot";

const cfg = slackConfig();
if (!cfg.botToken || !cfg.appToken) {
  console.error("SLACK_BOT_TOKEN and SLACK_APP_TOKEN must be set (see README, Slack Curator bot).");
  process.exit(1);
}
const service = getBrandService();
const bot = createSlackBot({ ...cfg, botToken: cfg.botToken, appToken: cfg.appToken, service, store: getBrandStore() });
const { botUserId } = await bot.start();
console.log(`Curator bot connected (Socket Mode) as ${botUserId}; Brand "${cfg.brand}", watching ${cfg.watchChannels.map((c) => "#" + c).join(", ")}`);
const { syncMinutes } = slackSourceConfig();
let sourceTimer: NodeJS.Timeout | undefined;
if (syncMinutes > 0) {
  const sync = () =>
    service
      .syncSlack(cfg.brand)
      .then((s) =>
        console.log(
          `Slack Source sync ${s.status}: ${s.counts.new} new, ${s.counts.changed} changed, ${s.counts.failed} failed from ${s.channels.length} channels` +
            (s.error ? ` (${s.error.code}: ${s.error.action})` : ""),
        ),
      )
      .catch((e) => console.error("Slack Source sync failed", e));
  await sync();
  sourceTimer = setInterval(sync, syncMinutes * 60_000);
}
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (clearInterval(sourceTimer), bot.stop()).finally(() => process.exit(0)));
