import { notFound } from "next/navigation";
import { getBrandStore } from "@/brand-store";
import { BrandShell } from "@/components/brand-shell";
import { FileTree } from "@/components/file-tree";
import { VersionHistory } from "@/components/version-history";
import { appBaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
  searchParams: Promise<{ path?: string; version?: string }>;
};

/** Context view: the Brand file tree, raw File ("view as agent"), and Version history with diffs. */
export default async function ContextView({ params, searchParams }: Props) {
  const { brand } = await params;
  const { path, version } = await searchParams;
  const store = getBrandStore();
  const [files, pendingProposals] = await Promise.all([
    store.listFiles(brand),
    store.listProposals(brand, { status: "pending" }),
  ]);
  if (files.length === 0) notFound();

  const selected = path ?? (files.find((f) => f.path === "README.md") ?? files[0]).path;
  const file = await store.readFile(brand, selected, version ? Number(version) : undefined);
  const history = file ? await store.fileHistory(brand, selected) : [];
  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;

  return (
    <BrandShell
      brand={brand}
      activeTab="context"
      pendingCount={pendingProposals.length}
      mcpUrl={mcpUrl}
      sidebarExtra={
        <div>
          <p className="mb-2 px-2 text-xs font-medium uppercase tracking-wider text-neutral-400">Files</p>
          <FileTree brand={brand} files={files} selected={selected} />
        </div>
      }
    >
      {file ? (
        <div className="mx-auto max-w-4xl">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="font-mono text-lg font-medium">{file.path}</h2>
            <div className="text-sm text-neutral-500">
              Version {file.version} · {file.author} · {file.source} · {new Date(file.ts).toLocaleString()}
            </div>
          </div>
          <pre className="mt-6 overflow-x-auto whitespace-pre-wrap rounded-xl bg-neutral-50 p-6 font-mono text-sm leading-relaxed">
            {file.content}
          </pre>
          <VersionHistory brand={brand} path={file.path} currentVersion={file.version} versions={history} />
        </div>
      ) : (
        <p className="text-neutral-500">No such File: {selected}</p>
      )}
    </BrandShell>
  );
}
