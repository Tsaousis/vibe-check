import "../src/lib/load-env";
import { getBrandService } from "../src/brand-service";
import { getBrandStore } from "../src/brand-store";
import { slackConfig } from "../src/lib/env";
import { createSlackBot } from "../src/slack/bot";

const cfg = slackConfig();
if (!cfg.botToken || !cfg.appToken) {
  console.error("SLACK_BOT_TOKEN and SLACK_APP_TOKEN must be set (see README, Slack Curator bot).");
  process.exit(1);
}
const bot = createSlackBot({ ...cfg, botToken: cfg.botToken, appToken: cfg.appToken, service: getBrandService(), store: getBrandStore() });
const { botUserId } = await bot.start();
console.log(`Curator bot connected (Socket Mode) as ${botUserId}; Brand "${cfg.brand}", watching ${cfg.watchChannels.map((c) => "#" + c).join(", ")}`);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => bot.stop().finally(() => process.exit(0)));
