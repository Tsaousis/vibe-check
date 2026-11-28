import type { ParsedRuleItem } from "@/lib/brand-home-parser";
import { ConfidenceDot } from "./confidence-dot";
import { InlineMarkdown } from "./inline-markdown";
import { SourceChips } from "./source-chips";

interface RuleListProps {
  rules: ParsedRuleItem[];
  brand: string;
  availablePaths: string[];
  ordered?: boolean;
  title?: string;
}

export function RuleList({ rules, brand, availablePaths, ordered = false, title }: RuleListProps) {
  if (rules.length === 0) return null;

  const ListTag = ordered ? "ol" : "ul";

  return (
    <section className="space-y-3">
      {title && (
        <div className="flex items-center justify-between border-b border-neutral-200 pb-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            {title}
          </h3>
          <span className="font-mono text-[11px] text-neutral-400">
            {rules.length} {rules.length === 1 ? "Rule" : "Rules"}
          </span>
        </div>
      )}
      <ListTag className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white">
        {rules.map((rule, idx) => (
          <li key={`${rule.line ?? idx}-${rule.text.slice(0, 24)}`} className="px-4 py-3.5">
            <div className="flex items-start gap-3">
              <div className="mt-1.5 flex shrink-0 items-center gap-2">
                {ordered && (
                  <span className="min-w-[1.25rem] font-mono text-xs font-medium text-neutral-400">
                    {idx + 1}.
                  </span>
                )}
                <ConfidenceDot confidence={rule.confidence} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] leading-relaxed text-neutral-900">
                  <InlineMarkdown text={rule.text} brand={brand} availablePaths={availablePaths} />
                </p>
                {rule.sources.length > 0 && (
                  <div className="mt-2">
                    <SourceChips sources={rule.sources} />
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ListTag>
    </section>
  );
}
