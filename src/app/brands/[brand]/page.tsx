import Link from "next/link";
import { notFound } from "next/navigation";
import { getBrandStore } from "@/brand-store";
import { FileTree } from "@/components/file-tree";
import { appBaseUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ brand: string }>;
  searchParams: Promise<{ path?: string; version?: string }>;
};

/** Context view: the Brand file tree and the raw File ("view as agent"). */
export default async function ContextView({ params, searchParams }: Props) {
  const { brand } = await params;
  const { path, version } = await searchParams;
  const store = getBrandStore();
  const files = await store.listFiles(brand);
  if (files.length === 0) notFound();

  const selected = path ?? (files.find((f) => f.path === "README.md") ?? files[0]).path;
  const file = await store.readFile(brand, selected, version ? Number(version) : undefined);
  const history = file ? await store.fileHistory(brand, selected) : [];
  const mcpUrl = `${appBaseUrl()}/api/mcp/${brand}`;

  return (
    <div className="flex min-h-screen">
      <aside className="w-72 shrink-0 border-r border-neutral-100 p-4">
        <Link href="/" className="text-sm text-neutral-400 hover:text-neutral-900">
          ← Brands
        </Link>
        <h1 className="mt-3 text-2xl font-semibold">{brand}</h1>
        <div className="mt-2 flex items-center gap-3 text-xs">
          <span className="font-medium uppercase tracking-wider text-neutral-900">Context</span>
          <Link
            href={`/brands/${brand}/studio`}
            className="uppercase tracking-wider text-neutral-400 hover:text-neutral-900"
          >
            Studio →
          </Link>
        </div>
        <nav className="mt-6">
          <FileTree brand={brand} files={files} selected={selected} />
        </nav>
        <div className="mt-8 rounded-lg bg-neutral-50 p-3 text-xs">
          <div className="font-medium text-neutral-500">MCP URL</div>
          <code className="mt-1 block break-all">{mcpUrl}</code>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">
        {file ? (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-mono text-lg">{file.path}</h2>
              <div className="text-sm text-neutral-500">
                Version {file.version} · {file.author} · {new Date(file.ts).toLocaleString()}
              </div>
            </div>
            <pre className="mt-6 overflow-x-auto whitespace-pre-wrap rounded-xl bg-neutral-50 p-6 font-mono text-sm leading-relaxed">
              {file.content}
            </pre>
            {history.length > 1 && (
              <div className="mt-8">
                <h3 className="text-xs uppercase tracking-wider text-neutral-400">Version history</h3>
                <ul className="mt-2 text-sm">
                  {history.map((v) => (
                    <li key={v.version}>
                      <Link
                        href={`/brands/${brand}?path=${encodeURIComponent(v.path)}&version=${v.version}`}
                        className="hover:underline"
                      >
                        v{v.version}
                      </Link>{" "}
                      <span className="text-neutral-500">
                        {v.deleted ? "deleted" : v.source} · {v.author} · {new Date(v.ts).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <p className="text-neutral-500">No such File: {selected}</p>
        )}
      </main>
    </div>
  );
}
