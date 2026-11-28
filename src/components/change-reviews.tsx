"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatSourceTag, type Proposal, type Rule } from "@/domain";
import { DiffView } from "./diff-view";

export interface ReviewItem {
  proposal: Proposal;
  /** Map from File path -> content before this Proposal's change. */
  baseContents: Record<string, string>;
}

interface ChangeReviewsProps {
  brand: string;
  initialItems: ReviewItem[];
}

function formatTriggerChip(proposal: Proposal): string {
  const detail = proposal.source.detail;
  switch (proposal.trigger) {
    case "slack":
      return detail ? `Slack · ${detail}` : "Slack";
    case "reference":
      return detail ? `Reference · ${detail}` : "Reference";
    case "studio":
      return /keep this/i.test(proposal.summary) ? `Studio "Keep this"` : `Studio "Never this"`;
    case "onboarding":
      return "Onboarding";
    case "client_agent":
      return detail ? `Client agent · ${detail}` : "Client agent";
    case "human":
      return detail ? `Human · ${detail}` : "Human";
  }
}

function previewEditedContent(proposal: Proposal, path: string, originalContent: string, editedRuleTexts: string[]): string {
  let content = originalContent;
  proposal.rules.forEach((rule, idx) => {
    const nextText = editedRuleTexts[idx];
    if (nextText === undefined || nextText === rule.text) return;
    if (rule.path && rule.path !== path) return;
    const tags = rule.sources.map(formatSourceTag).join(" ");
    const oldBullet = `- ${rule.text}${tags ? ` ${tags}` : ""}`;
    const nextBullet = `- ${nextText}${tags ? ` ${tags}` : ""}`;
    if (content.includes(oldBullet)) {
      content = content.replace(oldBullet, nextBullet);
    } else if (content.includes(rule.text)) {
      content = content.replace(rule.text, nextText);
    }
  });
  return content;
}

function formatTime(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function ProposalCard({
  brand,
  item,
  onDecided,
}: {
  brand: string;
  item: ReviewItem;
  onDecided: (updated: Proposal) => void;
}) {
  const { proposal, baseContents } = item;
  const [editing, setEditing] = useState(false);
  const [rawMode, setRawMode] = useState(false);
  const [ruleTexts, setRuleTexts] = useState<string[]>(() => proposal.rules.map((r) => r.text));
  const [rawContents, setRawContents] = useState<Record<string, string>>(() =>
    Object.fromEntries(proposal.changes.map((c) => [c.path, c.content])),
  );
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveChanges = proposal.changes.map((change) => ({
    ...change,
    content: rawMode
      ? (rawContents[change.path] ?? change.content)
      : editing
        ? previewEditedContent(proposal, change.path, change.content, ruleTexts)
        : change.content,
  }));

  async function handleAccept() {
    setBusy("accept");
    setError(null);
    try {
      const edits = editing
        ? rawMode
          ? { changes: effectiveChanges }
          : {
              rules: proposal.rules.map((r, i): Rule => ({ ...r, text: ruleTexts[i] ?? r.text })),
              changes: effectiveChanges,
            }
        : undefined;

      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/proposals/${encodeURIComponent(proposal.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept", edits }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to apply Proposal");
      setEditing(false);
      onDecided(data.proposal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply Proposal");
    } finally {
      setBusy(null);
    }
  }

  async function handleReject() {
    setBusy("reject");
    setError(null);
    try {
      const res = await fetch(`/api/brands/${encodeURIComponent(brand)}/proposals/${encodeURIComponent(proposal.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to discard Proposal");
      onDecided(data.proposal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to discard Proposal");
    } finally {
      setBusy(null);
    }
  }

  const isPending = proposal.status === "pending";

  return (
    <article className="rounded-xl border border-neutral-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
              {formatTriggerChip(proposal)}
            </span>
            {!isPending && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  proposal.status === "accepted" ? "bg-emerald-50 text-emerald-800" : "bg-neutral-100 text-neutral-500"
                }`}
              >
                {proposal.status === "accepted" ? "Approved" : "Discarded"}
              </span>
            )}
            <span className="text-xs text-neutral-400">{formatTime(proposal.createdAt)}</span>
          </div>
          <h3 className="text-base font-semibold text-neutral-900">{proposal.summary}</h3>
        </div>

        {isPending && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleAccept}
              className="rounded-full bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50"
            >
              {busy === "accept" ? "Applying…" : editing ? "Save & Yes" : "Yes"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                if (editing) {
                  setRuleTexts(proposal.rules.map((r) => r.text));
                  setRawContents(Object.fromEntries(proposal.changes.map((c) => [c.path, c.content])));
                  setRawMode(false);
                }
                setEditing((prev) => !prev);
              }}
              className="rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-50 disabled:opacity-50"
            >
              {editing ? "Cancel" : "Edit"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleReject}
              className="rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-sm font-medium text-neutral-500 transition-colors hover:border-neutral-300 hover:text-neutral-900 disabled:opacity-50"
            >
              {busy === "reject" ? "Discarding…" : "No"}
            </button>
          </div>
        )}
      </div>

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}

      {editing && isPending && (
        <div className="mt-4 space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-neutral-500">
              {rawMode ? "Edit File content" : "Edit Rule text before applying"}
            </span>
            <button
              type="button"
              onClick={() => setRawMode((v) => !v)}
              className="text-xs text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline"
            >
              {rawMode ? "Switch to Rule editor" : "Edit raw Markdown"}
            </button>
          </div>

          {!rawMode && proposal.rules.length > 0 ? (
            <div className="space-y-2">
              {proposal.rules.map((rule, idx) => (
                <div key={idx} className="space-y-1">
                  <label className="block text-xs text-neutral-500">
                    Rule {idx + 1} ({rule.path ?? proposal.changes[0]?.path})
                  </label>
                  <input
                    type="text"
                    value={ruleTexts[idx] ?? ""}
                    onChange={(e) => {
                      const next = [...ruleTexts];
                      next[idx] = e.target.value;
                      setRuleTexts(next);
                    }}
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {proposal.changes.map((c) => (
                <div key={c.path} className="space-y-1">
                  <label className="block font-mono text-xs text-neutral-500">{c.path}</label>
                  <textarea
                    rows={8}
                    value={rawContents[c.path] ?? ""}
                    onChange={(e) => setRawContents((prev) => ({ ...prev, [c.path]: e.target.value }))}
                    className="w-full rounded-lg border border-neutral-300 bg-white p-3 font-mono text-xs text-neutral-900 focus:border-neutral-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 space-y-4">
        {effectiveChanges.map((change) => (
          <div key={change.path} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <Link
                href={`/brands/${brand}?path=${encodeURIComponent(change.path)}`}
                className="font-mono font-medium text-neutral-800 hover:underline"
              >
                {change.path}
              </Link>
              <span className="text-neutral-400">
                {change.baseVersion ? `based on v${change.baseVersion}` : "new File"}
              </span>
            </div>
            <DiffView before={baseContents[change.path] ?? ""} after={change.content} compact />
          </div>
        ))}
      </div>

      {(proposal.affectedSkills.length > 0 || proposal.conflictingExemplary.length > 0 || !isPending) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
          <div className="flex flex-wrap items-center gap-2">
            {proposal.affectedSkills.length > 0 && (
              <span>
                Affected Skills:{" "}
                <span className="font-mono text-neutral-700">{proposal.affectedSkills.join(", ")}</span>
              </span>
            )}
            {proposal.conflictingExemplary.length > 0 && (
              <span className="text-amber-700">
                Conflicts with Exemplary work: {proposal.conflictingExemplary.join(", ")}
              </span>
            )}
          </div>
          {!isPending && proposal.decidedAt && (
            <span>
              {proposal.status === "accepted" ? "Approved" : "Discarded"} by {proposal.decidedBy ?? "human"} ·{" "}
              {formatTime(proposal.decidedAt)}
            </span>
          )}
        </div>
      )}
    </article>
  );
}

export function ChangeReviews({ brand, initialItems }: ChangeReviewsProps) {
  const router = useRouter();
  const [items, setItems] = useState<ReviewItem[]>(initialItems);

  const pending = items.filter((i) => i.proposal.status === "pending");
  const history = items.filter((i) => i.proposal.status !== "pending");
  const approvedCount = history.filter((i) => i.proposal.status === "accepted").length;
  const discardedCount = history.filter((i) => i.proposal.status === "rejected").length;

  function handleDecided(updated: Proposal) {
    setItems((prev) => prev.map((it) => (it.proposal.id === updated.id ? { ...it, proposal: updated } : it)));
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl">
      <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-neutral-100 pb-6">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-neutral-900">Change reviews</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Every Rule change flows through a Proposal. Yes writes a new Version immediately; Client agents can propose but never edit.
          </p>
        </div>
        <div className="text-sm text-neutral-500 tabular-nums">
          <span className="font-medium text-neutral-900">{pending.length} pending</span>
          <span className="mx-2 text-neutral-300">·</span>
          <span>
            History: {approvedCount} approved · {discardedCount} discarded
          </span>
        </div>
      </header>

      <section className="mt-8">
        <h3 className="text-xs font-medium uppercase tracking-wider text-neutral-400">
          Pending ({pending.length})
        </h3>
        {pending.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-neutral-200 p-8 text-center text-sm text-neutral-500">
            All caught up. No pending Proposals for <span className="font-medium text-neutral-800">{brand}</span>.
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            {pending.map((item) => (
              <ProposalCard key={item.proposal.id} brand={brand} item={item} onDecided={handleDecided} />
            ))}
          </div>
        )}
      </section>

      <section className="mt-12">
        <h3 className="text-xs font-medium uppercase tracking-wider text-neutral-400">
          History: {approvedCount} approved · {discardedCount} discarded
        </h3>
        {history.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No decided Proposals yet.</p>
        ) : (
          <div className="mt-3 space-y-4">
            {history.map((item) => (
              <ProposalCard key={item.proposal.id} brand={brand} item={item} onDecided={handleDecided} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
