import "../src/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getBrandService } from "../src/brand-service";

const BRANDS = process.argv.slice(2).map((a) => { const [id, url] = a.split("="); return { id, url, group: "partner" }; });

const clip = (v: unknown, n = 300) => (typeof v === "string" ? v : JSON.stringify(v ?? null)).slice(0, n);

async function run(b: (typeof BRANDS)[number]) {
  const svc = getBrandService();
  const r: Record<string, any> = { ...b, errors: [], conflicts: [], logs: 0 };
  const t0 = Date.now();
  try {
    for await (const ev of svc.onboard(b.id, b.url, { research: true })) {
      if (ev.type === "log") r.logs++;
      if (ev.type === "error") r.errors.push(clip(`${ev.source ?? ""} ${ev.message}`, 200));
      if (ev.type === "conflict") r.conflicts.push(ev.question);
      if (ev.type === "done") r.files = ev.files;
    }
    r.onboardMs = Date.now() - t0;
    for (const q of r.conflicts) await svc.answerConflict(b.id, { questionId: q.id, optionId: q.options[0]?.id });
    try {
      const ap = await svc.approve(b.id, { approvedBy: "Vibe Check demo" });
      r.approval = { version: ap.approval.version, reused: ap.reused, skills: clip(ap.skills, 600) };
    } catch (e) {
      r.approvalError = clip((e as Error).message, 400);
    }
    r.skills = (await svc.listSkills(b.id)).map((s: any) => s.path ?? s.workflow ?? s.name);
    const ctx: any = await svc.brandContext(b.id, "Write a TikTok script for our next product launch", { limit: 8, client: "onboarding", log: true });
    r.context = clip(ctx, 900);
  } catch (e) {
    r.fatal = clip((e as Error).stack ?? (e as Error).message, 600);
  }
  r.totalMs = Date.now() - t0;
  return r;
}

async function main() {
  const list = BRANDS;
  mkdirSync("partner-report", { recursive: true });
  const results: any[] = [];
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Number(process.env.ONBOARD_CONCURRENCY || 3) }, async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        const r = await run(b);
        results.push(r);
        writeFileSync(`partner-report/${b.id}.json`, JSON.stringify(r, null, 2));
        console.log(`${b.id}: files=${r.files?.length ?? 0} conflicts=${r.conflicts.length} errors=${r.errors.length} approval=${r.approval ? "v" + r.approval.version : "FAIL"} skills=${r.skills?.length ?? 0} ${Math.round(r.totalMs / 1000)}s${r.fatal ? " FATAL " + r.fatal.slice(0, 120) : ""}${r.approvalError ? " APPROVE " + r.approvalError.slice(0, 120) : ""}`);
      }
    }),
  );
  writeFileSync("partner-report/brands.json", JSON.stringify(results, null, 2));
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
