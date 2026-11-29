import "../src/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getBrandService } from "../src/brand-service";

const brand = process.env.E2E_BRAND || "halden";
const notion = (process.env.E2E_NOTION || "").split(",").filter(Boolean);
const figma = process.env.E2E_FIGMA || "";
const phase = process.argv[2] || "baseline";
const clip = (v: unknown, n = 400) => (typeof v === "string" ? v : JSON.stringify(v ?? null)).slice(0, n);
const svc = getBrandService();
const out: Record<string, any> = { brand, phase };

async function skills() {
  const s: Record<string, unknown> = {};
  for (const w of ["social/create-tiktok", "social/create-linkedin-post", "social/create-instagram-post"]) {
    const f: any = await svc.getSkill(brand, w);
    s[w] = f ? { version: f.version, head: clip(f.content, 160) } : null;
  }
  return s;
}

async function acceptAll(ids: string[], label: string) {
  for (const id of ids) {
    try {
      const r: any = await svc.accept(brand, id, { decidedBy: "e2e-owner" });
      out[label].push({ id, accepted: clip(r, 500) });
    } catch (e) {
      out[label].push({ id, error: clip((e as Error).message) });
    }
  }
}

async function sync() {
  const runs: Record<string, any> = {};
  if (notion.length) runs.notion = await svc.syncNotion(brand, notion);
  if (figma) runs.figma = await svc.syncFigma(brand, figma);
  runs.canva = await svc.syncCanva(brand).catch((e) => ({ status: "failed", error: (e as Error).message }));
  for (const [k, r] of Object.entries(runs)) out[`sync_${k}`] = { status: r.status, counts: r.counts, changeReviews: r.changeReviews, failed: clip(r.failed, 300), error: r.error };
  return Object.values(runs).flatMap((r: any) => r.changeReviews ?? []);
}

async function main() {
  out.skillsBefore = await skills();
  if (phase === "onboard") {
    const ev: any[] = [];
    const events = process.env.E2E_BRANDBOOK
      ? svc.importBrandbook(brand, { pdf: { name: "brand-guidelines.pdf", data: new Uint8Array(require("node:fs").readFileSync(process.env.E2E_BRANDBOOK)) } })
      : svc.onboard(brand, "", { connectors: [process.env.E2E_ONBOARD || "figma"], targets: { figma, notion: notion.join(","), brandbook: "" } });
    for await (const e of events) if (e.type !== "log") ev.push(clip(e, 200));
    out.onboard = ev.slice(-8);
    out.approve = clip(await svc.approve(brand, { approvedBy: "e2e-owner" }).catch((e) => (e as Error).message), 500);
  } else if (phase === "baseline" || phase === "resync") {
    const ids = await sync();
    out.changeReviewsAccepted = [];
    if (phase === "resync") await acceptAll(ids, "changeReviewsAccepted");
  } else if (phase === "slack") {
    out.slack = [];
    for (const text of (process.env.E2E_SLACK || "").split("||").filter(Boolean)) {
      const p: any = await svc.propose(brand, "slack", { text, source: { kind: "slack", detail: "e2e #brand" } as any, author: "e2e-owner" });
      const entry: any = { text, proposal: p ? { id: p.id, summary: p.summary, changes: p.changes?.map((c: any) => c.path), rules: clip(p.rules, 300) } : null };
      if (p) entry.accept = clip(await svc.accept(brand, p.id, { decidedBy: "e2e-owner" }).then((r: any) => r).catch((e) => (e as Error).message), 300);
      out.slack.push(entry);
    }
  }
  out.skillsAfter = await skills();
  out.context = clip(await svc.brandContext(brand, "Write a TikTok caption for our new glaze", { limit: 6, client: "e2e", log: true }), 1200);
  mkdirSync("e2e-report", { recursive: true });
  writeFileSync(`e2e-report/live-${brand}-${phase}-${Date.now()}.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 1).slice(0, 3500));
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
