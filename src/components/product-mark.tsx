export function ProductMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg className="h-7 w-7 shrink-0" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M2 4h8.25L16 18.35 12.7 27 2 4Z" fill="#1F232B" />
        <path d="M21.75 4H30L18.8 28h-6.5L21.75 4Z" fill="#1F232B" />
      </svg>
      <span className={`text-[15px] font-medium tracking-[-0.02em] text-black ${compact ? "hidden sm:inline" : ""}`}>
        Vibe Check
      </span>
    </span>
  );
}
