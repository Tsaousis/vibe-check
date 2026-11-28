import type { Confidence } from "@/domain";

const LABELS: Record<Confidence, string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Low confidence",
};

const DESCRIPTIONS: Record<Confidence, string> = {
  high: "High confidence — explicitly documented, human-approved, or code-extracted.",
  medium: "Medium confidence — inferred from live brand surfaces.",
  low: "Low confidence — tentative observation; verify with the brand team.",
};

interface ConfidenceDotProps {
  confidence: Confidence;
  showLabel?: boolean;
  size?: "sm" | "md";
}

/**
 * Strictly monochrome Confidence dot:
 * - high: solid black circle
 * - medium: half-filled black/neutral circle
 * - low: hollow neutral-ringed circle
 */
export function ConfidenceDot({ confidence, showLabel = false, size = "sm" }: ConfidenceDotProps) {
  const px = size === "md" ? 10 : 8;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5"
      title={DESCRIPTIONS[confidence]}
      aria-label={LABELS[confidence]}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 10 10"
        className="shrink-0"
        aria-hidden="true"
      >
        {confidence === "high" && (
          <circle cx="5" cy="5" r="4.25" fill="#121212" />
        )}
        {confidence === "medium" && (
          <>
            <circle cx="5" cy="5" r="4" fill="#FFFFFF" stroke="#525252" strokeWidth="1.25" />
            <path d="M5 1 A4 4 0 0 0 5 9 Z" fill="#525252" />
          </>
        )}
        {confidence === "low" && (
          <circle cx="5" cy="5" r="4" fill="#FFFFFF" stroke="#A3A3A3" strokeWidth="1.35" />
        )}
      </svg>
      {showLabel && (
        <span className="text-xs font-medium text-neutral-600">{LABELS[confidence]}</span>
      )}
    </span>
  );
}
