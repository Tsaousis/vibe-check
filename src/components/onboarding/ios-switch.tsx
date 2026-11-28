"use client";

interface IosSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  accent?: "green" | "blue";
  disabled?: boolean;
}

/** Crisp iOS-style springy toggle switch. */
export function IosSwitch({ checked, onChange, label, accent = "green", disabled = false }: IosSwitchProps) {
  const activeBg = accent === "blue" ? "bg-[#0071E3]" : "bg-[#34C759]";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[28px] w-[46px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3] disabled:cursor-not-allowed disabled:opacity-45 ${
        checked ? activeBg : "bg-[#E5E5EA]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-[24px] w-[24px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.18),0_0_1px_rgba(0,0,0,0.1)] transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
          checked ? "translate-x-[18px]" : "translate-x-0"
        }`}
      />
    </button>
  );
}
