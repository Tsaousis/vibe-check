import type { RuleSource } from "@/domain";
import { formatSourceLabel } from "@/lib/brand-home-parser";

interface SourceChipsProps {
  sources: RuleSource[];
  className?: string;
}

export function SourceChips({ sources, className = "" }: SourceChipsProps) {
  if (sources.length === 0) return null;

  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {sources.map((src, idx) => {
        const { label, href, full } = formatSourceLabel(src);
        const content = (
          <>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-neutral-900">
              {src.kind}
            </span>
            {label && label !== src.kind && (
              <>
                <span className="text-neutral-300" aria-hidden="true">
                  ·
                </span>
                <span className="max-w-[180px] truncate text-neutral-600">{label}</span>
              </>
            )}
          </>
        );

        const baseClasses =
          "inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[11px] leading-tight transition-colors";

        if (href) {
          return (
            <a
              key={`${full}-${idx}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={full}
              className={`${baseClasses} hover:border-neutral-900 hover:bg-white`}
            >
              {content}
              <span className="text-[10px] text-neutral-400" aria-hidden="true">
                ↗
              </span>
            </a>
          );
        }

        return (
          <span key={`${full}-${idx}`} title={full} className={baseClasses}>
            {content}
          </span>
        );
      })}
    </span>
  );
}
