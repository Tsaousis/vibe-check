import { compactDiff, diffLines } from "@/lib/diff";

export interface DiffViewProps {
  before: string;
  after: string;
  /** When true, collapses unchanged context outside a +/- 2 line radius. */
  compact?: boolean;
  emptyLabel?: string;
}

/** Renders red/green line diffs between two File Versions or a Proposal's before/after. */
export function DiffView({ before, after, compact = true, emptyLabel = "No line changes." }: DiffViewProps) {
  const all = diffLines(before, after);
  const rows = compact ? compactDiff(all, 2) : all;

  if (rows.length === 0) {
    return <p className="rounded-lg border border-neutral-100 bg-neutral-50 px-4 py-3 text-xs text-neutral-500">{emptyLabel}</p>;
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white font-mono text-xs leading-relaxed">
      {rows.map((line, idx) => {
        if (line === null) {
          return (
            <div key={`gap-${idx}`} className="border-y border-neutral-100 bg-neutral-50 px-3 py-0.5 text-neutral-400">
              ···
            </div>
          );
        }
        const rowClass =
          line.type === "add"
            ? "bg-emerald-50 text-emerald-950"
            : line.type === "remove"
              ? "bg-rose-50 text-rose-950"
              : "bg-white text-neutral-600";
        const marker = line.type === "add" ? "+" : line.type === "remove" ? "−" : " ";
        const markerClass =
          line.type === "add" ? "text-emerald-700" : line.type === "remove" ? "text-rose-700" : "text-neutral-300";

        return (
          <div key={`${line.type}-${line.oldLine ?? ""}-${line.newLine ?? ""}-${idx}`} className={`flex whitespace-pre ${rowClass}`}>
            <span className="w-10 shrink-0 select-none border-r border-neutral-100 px-2 py-0.5 text-right text-[11px] text-neutral-400">
              {line.oldLine ?? ""}
            </span>
            <span className="w-10 shrink-0 select-none border-r border-neutral-100 px-2 py-0.5 text-right text-[11px] text-neutral-400">
              {line.newLine ?? ""}
            </span>
            <span className={`w-6 shrink-0 select-none px-1.5 py-0.5 text-center font-semibold ${markerClass}`}>{marker}</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words py-0.5 pr-3">{line.text || " "}</span>
          </div>
        );
      })}
    </div>
  );
}
