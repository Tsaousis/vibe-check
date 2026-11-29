import matter from "gray-matter";
import type { BrandStore } from "@/brand-store";
import type { BrandFile, BrandId, FileVersion } from "@/domain";

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_BYTES = 256_000;
const IMPORT_HOSTS = new Set(["github.com", "raw.githubusercontent.com"]);

export type WorkflowSkillOrigin = "customer" | "imported" | "generated";

export interface WorkflowSkill {
  workflow: string;
  path: string;
  name: string;
  description: string;
  origin: WorkflowSkillOrigin;
  source?: string;
  version: number;
  updatedAt: string;
}

export interface SaveWorkflowSkillInput {
  workflow: string;
  content?: string;
  url?: string;
  name?: string;
  description?: string;
  author?: string;
}

export function assertWorkflow(workflow: string): string {
  const value = workflow.trim().toLowerCase();
  const segments = value.split("/");
  if (segments.length < 2 || segments.length > 4 || segments.some((segment) => !SEGMENT.test(segment))) {
    throw new Error("Workflow must contain 2–4 lowercase slug segments, for example social/create-tiktok.");
  }
  return value;
}

export function workflowSkillPath(workflow: string): string {
  return `skills/${assertWorkflow(workflow)}/SKILL.md`;
}

function legacyWorkflow(brand: BrandId, path: string): string | null {
  const channel =
    path.match(new RegExp(`^skills/${brand}-(tiktok|linkedin|instagram)/SKILL\\.md$`))?.[1] ??
    path.match(/^skills\/[a-z0-9-]+-(tiktok|linkedin|instagram)\/SKILL\.md$/)?.[1];
  if (channel === "tiktok") return "social/create-tiktok";
  if (channel === "linkedin") return "social/create-linkedin-post";
  if (channel === "instagram") return "social/create-instagram-post";
  return null;
}

function workflowFromPath(brand: BrandId, path: string): string | null {
  const current = path.match(/^skills\/(.+)\/SKILL\.md$/)?.[1];
  if (!current) return null;
  return legacyWorkflow(brand, path) ?? (current.includes("/") ? current : null);
}

function summary(brand: BrandId, file: BrandFile): WorkflowSkill | null {
  const workflow = String(matter(file.content).data.workflow ?? workflowFromPath(brand, file.path) ?? "");
  if (!workflow) return null;
  const parsed = matter(file.content);
  return {
    workflow,
    path: file.path,
    name: String(parsed.data.name ?? workflow.split("/").at(-1)),
    description: String(parsed.data.description ?? ""),
    origin: (parsed.data.origin as WorkflowSkillOrigin | undefined) ?? (legacyWorkflow(brand, file.path) ? "generated" : "customer"),
    ...(parsed.data.source ? { source: String(parsed.data.source) } : {}),
    version: file.version,
    updatedAt: file.ts,
  };
}

export async function listWorkflowSkills(store: BrandStore, brand: BrandId): Promise<WorkflowSkill[]> {
  const entries = (await store.listFiles(brand, { prefix: "skills/" })).filter((entry) => entry.path.endsWith("/SKILL.md"));
  const files = await Promise.all(entries.map((entry) => store.readFile(brand, entry.path)));
  return files
    .filter((file): file is BrandFile => Boolean(file))
    .map((file) => summary(brand, file))
    .filter((skill): skill is WorkflowSkill => Boolean(skill))
    .sort((a, b) => a.workflow.localeCompare(b.workflow));
}

export async function getWorkflowSkill(
  store: BrandStore,
  brand: BrandId,
  workflow: string,
): Promise<BrandFile | null> {
  const normalized = assertWorkflow(workflow);
  const current = await store.readFile(brand, workflowSkillPath(normalized));
  if (current) return current;
  const legacy = (await listWorkflowSkills(store, brand)).find((skill) => skill.workflow === normalized);
  return legacy ? store.readFile(brand, legacy.path) : null;
}

function importUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || !IMPORT_HOSTS.has(url.hostname)) {
    throw new Error("Skill imports must use an HTTPS GitHub URL.");
  }
  if (url.hostname === "github.com") {
    const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
    if (!match) throw new Error("GitHub Skill URLs must point to a file.");
    return new URL(`https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}/${match[4]}`);
  }
  return url;
}

export async function saveWorkflowSkill(
  store: BrandStore,
  brand: BrandId,
  input: SaveWorkflowSkillInput,
  fetcher: typeof fetch = fetch,
): Promise<{ skill: WorkflowSkill; version: FileVersion }> {
  const workflow = assertWorkflow(input.workflow);
  if (Boolean(input.content) === Boolean(input.url)) {
    throw new Error("Provide exactly one of content or url.");
  }
  let content = input.content?.trim() ?? "";
  let source = "customer";
  let origin: WorkflowSkillOrigin = "customer";
  if (input.url) {
    const url = importUrl(input.url);
    const response = await fetcher(url, { redirect: "error" });
    if (!response.ok) throw new Error(`Skill import failed (${response.status}).`);
    content = (await response.text()).trim();
    source = input.url;
    origin = "imported";
  }
  if (!content || Buffer.byteLength(content) > MAX_SKILL_BYTES) {
    throw new Error(`Skill content must be between 1 and ${MAX_SKILL_BYTES} bytes.`);
  }
  const parsed = matter(content);
  const name = input.name?.trim() || String(parsed.data.name ?? workflow.split("/").at(-1));
  const description = input.description?.trim() || String(parsed.data.description ?? "");
  if (!description) throw new Error("Skill description is required so agents can match the workflow.");
  const rendered = matter.stringify(parsed.content.trimStart(), {
    ...parsed.data,
    name,
    description,
    workflow,
    origin,
    ...(input.url ? { source: input.url } : {}),
  });
  const version = await store.writeFile({
    brand,
    path: workflowSkillPath(workflow),
    content: rendered,
    source,
    author: input.author?.trim() || "human",
  });
  return { skill: summary(brand, version)!, version };
}
