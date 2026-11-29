/** Qontext wordmark with the Vibe Check product name, used in every app header. */
export function ProductMark({ inverted = false, compact = false }: { inverted?: boolean; compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/qontext/logo.svg"
        alt="Qontext"
        width={96}
        height={20}
        className={`h-[18px] w-auto ${inverted ? "invert" : ""}`}
      />
      <span className={`h-4 w-px ${inverted ? "bg-white/25" : "bg-[#D5D7DA]"} ${compact ? "hidden sm:block" : ""}`} aria-hidden="true" />
      <span className={`text-[15px] font-medium tracking-[-0.02em] ${inverted ? "text-white" : "text-[#000000]"} ${compact ? "hidden sm:inline" : ""}`}>
        Vibe Check
      </span>
    </span>
  );
}
