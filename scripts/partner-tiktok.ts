import "../src/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getBrandService } from "../src/brand-service";
import { getLlm } from "../src/ai";

const svc = getBrandService();
const llm = getLlm();
const TASK = "TikTok video: hook, mission, positioning, product, audience, voice, messaging, colors, typography, visual identity";
const SHAPE = `{"fps":30,"fontFamily":"<Brand font from typography, else Inter>","palette":{"background":"#hex","text":"#hex","accent":"#hex"},"scenes":[{"start":0,"duration":2.5,"hook":true,"headline":"<= 7 words","subtitle":"<= 14 words","background":"#hex","color":"#hex","accent":"#hex"}]}`;

async function tiktok(brand: string) {
  const ctx: any = await svc.brandContext(brand, TASK, { limit: 24, client: "tiktok-studio", log: true });
  const skill = await svc.getSkill(brand, "tiktok").catch(() => null);
  const ask = (extra: string) =>
    llm.generate({
      task: "studio.tiktok",
      tier: "pro",
      json: true,
      temperature: 0.6,
      system: "You storyboard 9:16 TikToks that follow the Brand context and Skill exactly. Output JSON only.",
      prompt: `Brand context:\n${JSON.stringify(ctx.atoms, null, 1).slice(0, 16000)}\n\nTikTok Skill:\n${skill?.content ?? "(none)"}\n\nMake a 15-20 second TikTok with 6-7 scenes that introduces the Brand. Use only facts, colours and fonts from the Brand context; never mention approval, scores or metadata. Return exactly this JSON shape:\n${SHAPE}${extra}`,
    });
  let spec = JSON.parse(await ask(""));
  let verdict = await svc.police(brand, "tiktok", { type: "scene_spec", spec }, { client: "tiktok-studio", log: true });
  const v1 = verdict.score;
  for (let i = 0; i < 2 && verdict.verdict !== "pass"; i++) {
    spec = JSON.parse(await ask(`\n\nPrevious version:\n${JSON.stringify(spec)}\nFix every Brand Police issue:\n${verdict.issues.map((x) => `- ${x.rule} -> ${x.fix ?? ""}`).join("\n")}`));
    verdict = await svc.police(brand, "tiktok", { type: "scene_spec", spec }, { client: "tiktok-studio", log: true });
  }
  mkdirSync("partner-report/tiktok", { recursive: true });
  writeFileSync(`partner-report/tiktok/${brand}.json`, JSON.stringify({ brand, spec, police: { v1, ...verdict } }, null, 2));
  console.log(brand, "v1", v1, "final", verdict.score, verdict.verdict);
}

const results = await Promise.allSettled(process.argv.slice(2).map(tiktok));
results.forEach((r, i) => r.status === "rejected" && console.log(process.argv[i + 2], "ERROR", String(r.reason).slice(0, 200)));
