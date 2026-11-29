"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SourceSyncButton({ brand, kind }: { brand: string; kind: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function sync() {
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/brands/${encodeURIComponent(brand)}/sources/${encodeURIComponent(kind)}/sync`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      );
      const result = await response.json();
      if (!response.ok || result.status === "failed") {
        throw new Error(result.error?.action || result.error?.message || result.error || "Source sync failed");
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Source sync failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        disabled={pending}
        onClick={sync}
        className="inline-flex rounded-lg bg-neutral-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? "Syncing…" : "Sync now"}
      </button>
      {error ? <p className="mt-2 text-xs leading-relaxed text-red-600">{error}</p> : null}
    </div>
  );
}
