"use client";

import { useState, type FormEvent } from "react";
import type { WorkflowSkill } from "@/brand-service";

export function SkillLibrary({
  brand,
  initialSkills,
  canWrite = true,
}: {
  brand: string;
  initialSkills: WorkflowSkill[];
  canWrite?: boolean;
}) {
  const [skills, setSkills] = useState(initialSkills);
  const [workflow, setWorkflow] = useState("social/create-tiktok");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const response = await fetch(`/api/brands/${encodeURIComponent(brand)}/skills`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workflow,
        description: description || undefined,
        ...(url ? { url } : { content }),
      }),
    });
    const result = await response.json();
    setSaving(false);
    if (!response.ok) {
      setMessage(result.error ?? "Skill could not be saved.");
      return;
    }
    setSkills((current) =>
      [...current.filter((skill) => skill.workflow !== result.skill.workflow), result.skill].sort((a, b) =>
        a.workflow.localeCompare(b.workflow),
      ),
    );
    setMessage(`${result.skill.workflow} saved as Version ${result.skill.version}.`);
    setContent("");
    setUrl("");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <section className="space-y-3">
        {skills.length ? (
          skills.map((skill) => (
            <article key={skill.path} className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-mono text-xs text-neutral-500">{skill.workflow}</div>
                  <h2 className="mt-1 text-base font-semibold text-neutral-950">{skill.name}</h2>
                </div>
                <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-600">
                  {skill.origin}
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-neutral-600">
                {skill.description || "No description provided."}
              </p>
              <div className="mt-4 flex items-center justify-between text-xs text-neutral-400">
                <span>Version {skill.version}</span>
                <span className="font-mono">{skill.path}</span>
              </div>
            </article>
          ))
        ) : (
          <div className="rounded-2xl border border-dashed border-neutral-300 px-6 py-12 text-center text-sm text-neutral-500">
            No workflow Skills yet.
          </div>
        )}
      </section>

      {canWrite ? (
      <form onSubmit={save} className="h-fit rounded-2xl border border-neutral-200 bg-neutral-50 p-5">
        <h2 className="text-base font-semibold text-neutral-950">Add a Skill</h2>
        <p className="mt-1 text-xs leading-relaxed text-neutral-500">
          Paste a SKILL.md or import one from a public GitHub file.
        </p>
        <label className="mt-5 block text-xs font-semibold text-neutral-700">
          Workflow
          <input
            required
            value={workflow}
            onChange={(event) => setWorkflow(event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-neutral-950"
          />
        </label>
        <label className="mt-4 block text-xs font-semibold text-neutral-700">
          Description
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="When an agent should load this Skill"
            className="mt-1.5 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-950"
          />
        </label>
        <label className="mt-4 block text-xs font-semibold text-neutral-700">
          GitHub URL
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://github.com/.../blob/.../SKILL.md"
            className="mt-1.5 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs outline-none focus:border-neutral-950"
          />
        </label>
        <div className="my-3 text-center text-[10px] font-semibold uppercase tracking-widest text-neutral-400">or</div>
        <label className="block text-xs font-semibold text-neutral-700">
          SKILL.md
          <textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            disabled={Boolean(url)}
            rows={8}
            placeholder="# Create a TikTok..."
            className="mt-1.5 w-full resize-y rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-neutral-950 disabled:bg-neutral-100"
          />
        </label>
        <button
          type="submit"
          disabled={saving || (!url && !content)}
          className="mt-4 w-full rounded-lg bg-neutral-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save new Version"}
        </button>
        {message ? <p className="mt-3 text-xs leading-relaxed text-neutral-600">{message}</p> : null}
      </form>
      ) : (
        <aside className="h-fit rounded-2xl border border-neutral-200 bg-neutral-50 p-5 text-sm text-neutral-600">
          Your role can read Skills but cannot upload or edit them.
        </aside>
      )}
    </div>
  );
}
