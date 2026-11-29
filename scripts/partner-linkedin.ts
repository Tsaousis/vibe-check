import "../src/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getBrandService } from "../src/brand-service";
import { getLlm } from "../src/ai";

const svc = getBrandService();
const llm = getLlm();
const TASK = "Write a LinkedIn post about our mission, positioning and product for our audience, in our voice and messaging";

async function post(brand: string) {
  const ctx: any = await svc.brandContext(brand, TASK, { limit: 16, client: "linkedin-studio", log: true });
  const skill = await svc.getSkill(brand, "linkedin").catch(() => null);
  let text = await llm.generate({
    task: "studio.linkedin",
    tier: "pro",
    temperature: 0.7,
    system: "You write LinkedIn posts that follow the Brand context and Skill exactly. Output only the post text.",
    prompt: `Brand context:\n${JSON.stringify(ctx, null, 1).slice(0, 14000)}\n\nLinkedIn Skill:\n${skill?.content ?? "(none)"}\n\nTask: ${TASK}. 80-160 words. Use only facts from the Brand context atoms; never mention approval, limits, scores or metadata.`,
  });
  let verdict = await svc.police(brand, "linkedin", { type: "text", text }, { client: "linkedin-studio", log: true });
  const v1 = { text, verdict };
  for (let i = 0; i < 2 && verdict.verdict !== "pass"; i++) {
    text = await llm.generate({
      task: "studio.linkedin.revise",
      tier: "pro",
      temperature: 0.4,
      system: "You revise LinkedIn posts so they follow the Brand. Output only the revised post text.",
      prompt: `Brand context:\n${JSON.stringify(ctx, null, 1).slice(0, 14000)}\n\nPost:\n${text}\n\nBrand Police issues to fix:\n${verdict.issues.map((x) => `- ${x.rule} -> ${x.fix ?? ""}`).join("\n")}\n\nRewrite the post fixing every issue. Keep it 80-160 words and use only facts from the Brand context.`,
    });
    verdict = await svc.police(brand, "linkedin", { type: "text", text }, { client: "linkedin-studio", log: true });
  }
  mkdirSync("partner-report/linkedin", { recursive: true });
  writeFileSync(`partner-report/linkedin/${brand}.v1.md`, `${v1.text.trim()}\n\n---\nBrand Police: ${v1.verdict.score} ${v1.verdict.verdict}\n`);
  writeFileSync(`partner-report/linkedin/${brand}.md`, `${text.trim()}\n\n---\nBrand Police: ${verdict.score} ${verdict.verdict}\n${verdict.issues.map((i: any) => `- ${i.severity}: ${i.message ?? JSON.stringify(i)}`).join("\n")}\n`);
  console.log(brand, "v1", v1.verdict.score, "final", verdict.score, verdict.verdict);
}

const results = await Promise.allSettled(process.argv.slice(2).map(post));
results.forEach((r, i) => r.status === "rejected" && console.log(process.argv[i + 2], "ERROR", String(r.reason).slice(0, 200)));
