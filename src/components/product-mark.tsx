export function ProductMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        className="flex h-6 w-6 items-center justify-center rounded-md bg-[#1F232B] text-[12px] font-medium text-white"
        aria-hidden="true"
      >
        V
      </span>
      <span className={`text-[15px] font-medium tracking-[-0.02em] text-black ${compact ? "hidden sm:inline" : ""}`}>
        Vibe Check
      </span>
    </span>
  );
}
