import "../src/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getBrandService } from "../src/brand-service";

const BRANDS = [
  { id: "qontext", url: "https://qontext.ai", group: "Berlin partner" },
  { id: "tavily", url: "https://tavily.com", group: "partner" },
  { id: "aikido", url: "https://aikido.dev", group: "partner" },
  { id: "clickhouse", url: "https://clickhouse.com", group: "partner" },
  { id: "gradium", url: "https://gradium.ai", group: "partner" },
  { id: "zalando", url: "https://zalando.com", group: "big Berlin" },
  { id: "n26", url: "https://n26.com", group: "big Berlin" },
  { id: "hellofresh", url: "https://hellofresh.com", group: "big Berlin" },
  { id: "oatly", url: "https://oatly.com", group: "big" },
  { id: "einhorn", url: "https://einhorn.my", group: "small Berlin" },
];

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
      const ap = await svc.approve(b.id, { approvedBy: "e2e" });
      r.approval = { version: ap.approval.version, reused: ap.reused, skills: clip(ap.skills, 600) };
    } catch (e) {
      r.approvalError = clip((e as Error).message, 400);
    }
    r.skills = (await svc.listSkills(b.id)).map((s: any) => s.path ?? s.workflow ?? s.name);
    const ctx: any = await svc.brandContext(b.id, "Write a TikTok script for our next product launch", { limit: 8, client: "e2e", log: true });
    r.context = clip(ctx, 900);
  } catch (e) {
    r.fatal = clip((e as Error).stack ?? (e as Error).message, 600);
  }
  r.totalMs = Date.now() - t0;
  return r;
}

async function main() {
  const only = process.argv.slice(2);
  const list = only.length ? BRANDS.filter((b) => only.includes(b.id)) : BRANDS;
  mkdirSync("e2e-report", { recursive: true });
  const results: any[] = [];
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Number(process.env.E2E_CONCURRENCY || 3) }, async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        const r = await run(b);
        results.push(r);
        writeFileSync(`e2e-report/${b.id}.json`, JSON.stringify(r, null, 2));
        console.log(`${b.id}: files=${r.files?.length ?? 0} conflicts=${r.conflicts.length} errors=${r.errors.length} approval=${r.approval ? "v" + r.approval.version : "FAIL"} skills=${r.skills?.length ?? 0} ${Math.round(r.totalMs / 1000)}s${r.fatal ? " FATAL " + r.fatal.slice(0, 120) : ""}${r.approvalError ? " APPROVE " + r.approvalError.slice(0, 120) : ""}`);
      }
    }),
  );
  writeFileSync("e2e-report/brands.json", JSON.stringify(results, null, 2));
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
