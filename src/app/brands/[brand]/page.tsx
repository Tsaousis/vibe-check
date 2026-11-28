import { notFound } from "next/navigation";
import { assertBrandId, getBrandStore } from "@/brand-store";
import { FileViewer } from "@/components/brand-home/file-viewer";
import { FileTree, McpUrlFooter } from "@/components/file-tree";
import { VersionHistory } from "@/components/version-history";
import { appBaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

const MAX_UINT32 = 4_294_967_295;

type Props = {
  params: Promise<{ brand: string }>;
  searchParams: Promise<{ path?: string; version?: string; view?: string }>;
};

/** Context view: the Brand home File tree, visual File rendering, and "View as agent". */
export default async function ContextView({ params, searchParams }: Props) {
  const { brand } = await params;
  const { path, version, view } = await searchParams;
  if (!isValid(() => assertBrandId(brand))) notFound();
  const store = getBrandStore();
  const files = await store.listFiles(brand).catch(() => []);
  if (files.length === 0) notFound();

  const selected = path ?? (files.find((f) => f.path === "README.md") ?? files[0]).path;
  const parsedVersion = version ? Number(version) : NaN;
  const validVersion =
    Number.isInteger(parsedVersion) && parsedVersion >= 1 && parsedVersion <= MAX_UINT32 ? parsedVersion : undefined;

  // An invalid path (e.g. containing "..") is shown as "File not found" instead of a 500.
  const [file, history, brandAssets] = await Promise.all([
    store.readFile(brand, selected, validVersion).catch(() => null),
    store.fileHistory(brand, selected).catch(() => []),
    store.listAssets(brand),
  ]);

  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;
  const availablePaths = files.map((f) => f.path);
  const initialView = view === "agent" ? "agent" : "visual";

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] flex-1 flex-col md:flex-row">
      {/* Left sidebar: Brand home File tree + compact copyable MCP URL */}
      <aside className="flex w-full shrink-0 flex-col border-b border-neutral-200 bg-white md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:w-64 md:border-r md:border-b-0 lg:w-72">
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
            Brand home
          </span>
          <span className="font-mono text-[11px] text-neutral-400">
            {files.length} {files.length === 1 ? "File" : "Files"}
          </span>
        </div>

        <nav aria-label="Brand home File tree" className="flex-1 overflow-y-auto px-2.5 py-3">
          <FileTree brand={brand} files={files} selected={selected} />
        </nav>

        <div className="border-t border-neutral-200 p-3">
          <McpUrlFooter mcpUrl={mcpUrl} />
        </div>
      </aside>

      {/* Main File viewer */}
      <main className="min-w-0 flex-1 bg-white">
        {file ? (
          <FileViewer
            key={`${file.path}@${file.version}`}
            brand={brand}
            file={file}
            history={history}
            availablePaths={availablePaths}
            brandAssets={brandAssets}
            initialView={initialView}
          />
        ) : null}
        {file && history.length > 1 ? (
          <div className="mx-auto max-w-3xl px-8 pb-16">
            <VersionHistory
              key={`${file.path}@${history[0].version}`}
              brand={brand}
              path={file.path}
              currentVersion={file.version}
              versions={history}
            />
          </div>
        ) : null}
        {file ? null : (
          <div className="mx-auto max-w-3xl px-8 py-16">
            <h1 className="text-xl font-semibold text-neutral-950">File not found</h1>
            <p className="mt-2 text-sm text-neutral-500">
              No File exists at <code className="font-mono text-neutral-800">{selected}</code> in the{" "}
              <span className="font-medium text-neutral-900">{brand}</span> Brand home.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function isValid(check: () => unknown): boolean {
  try {
    check();
    return true;
  } catch {
    return false;
  }
}
