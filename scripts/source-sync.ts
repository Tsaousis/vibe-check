import "../src/lib/load-env";
import { getBrandService } from "../src/brand-service";
import { getBrandStore } from "../src/brand-store";
import { canvaTargetOptions } from "../src/connectors/canva";

const [brand, kind, ...targetParts] = process.argv.slice(2).filter((arg) => arg !== "--watch");
const watch = process.argv.includes("--watch");
const target = targetParts.join(" ").trim();
const intervalMs = Math.max(10_000, Number(process.env.SOURCE_SYNC_INTERVAL_MS || 60_000));

if (!brand || !["notion", "figma", "canva"].includes(kind ?? "")) {
  console.error("Usage: npm run sources:sync -- <brand> <notion|figma|canva> [target] [--watch]");
  process.exit(1);
}
const service = getBrandService();
const sync = async () => {
  const saved = target
    ? []
    : ((await service.sourceSyncStatus(brand, kind as "notion" | "figma" | "canva")).cursor
        ?.targets as string[] | undefined) ?? [];
  const resolvedTarget = target || saved.join(",");
  const canvaTarget = !target && saved[0] === "recent-designs" ? "" : resolvedTarget;
  if (!resolvedTarget && kind !== "canva") {
    throw new Error(`${kind} requires a target for the first sync.`);
  }
  const run =
    kind === "notion"
      ? await service.syncNotion(brand, saved.length ? saved : resolvedTarget)
      : kind === "figma"
        ? await service.syncFigma(brand, resolvedTarget)
        : await service.syncCanva(brand, canvaTargetOptions(canvaTarget));
  const { counts } = run;
  console.log(
    `${run.finishedAt} ${kind}: ${run.status}; ${counts.new} new, ${counts.changed} changed, ` +
      `${counts.unchanged} unchanged, ${run.changeReviews.length} Change Reviews`,
  );
};

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}
do {
  await sync();
  if (watch && !stopping) await new Promise((resolve) => setTimeout(resolve, intervalMs));
} while (watch && !stopping);
await getBrandStore().close();
