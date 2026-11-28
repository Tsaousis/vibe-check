"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { FileEntry } from "@/domain";

interface TreeNode {
  name: string;
  key: string;
  path?: string;
  version?: number;
  fileCount: number;
  children: Map<string, TreeNode>;
}

function buildTree(files: FileEntry[]): TreeNode {
  const root: TreeNode = { name: "", key: "", fileCount: files.length, children: new Map() };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    let prefix = "";
    parts.forEach((part, i) => {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (!node.children.has(part)) {
        node.children.set(part, { name: part, key: prefix, fileCount: 0, children: new Map() });
      }
      node = node.children.get(part)!;
      node.fileCount += 1;
      if (i === parts.length - 1) {
        node.path = f.path;
        node.version = f.version;
      }
    });
  }
  return root;
}

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  const folderOrder: Record<string, number> = {
    identity: 1,
    voice: 2,
    direction: 3,
    exemplary: 4,
    references: 5,
    skills: 6,
  };

  return nodes.sort((a, b) => {
    if (a.name === "README.md") return -1;
    if (b.name === "README.md") return 1;
    const af = a.path ? 0 : 1;
    const bf = b.path ? 0 : 1;
    if (af !== bf) return af - bf;
    const ao = folderOrder[a.name] ?? 99;
    const bo = folderOrder[b.name] ?? 99;
    if (ao !== bo) return ao - bo;
    return a.name.localeCompare(b.name);
  });
}

function TreeBranch({
  node,
  brand,
  selected,
  depth,
  collapsed,
  onToggle,
}: {
  node: TreeNode;
  brand: string;
  selected?: string;
  depth: number;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
}) {
  const items = sortNodes([...node.children.values()]);

  return (
    <ul className="space-y-0.5">
      {items.map((child) => {
        if (child.path) {
          const isActive = child.path === selected;
          const isReadme = child.path === "README.md";
          return (
            <li key={child.key}>
              <Link
                href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(child.path)}`}
                style={{ paddingLeft: 10 + depth * 14 }}
                className={`group flex items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-[13px] transition-colors ${
                  isActive
                    ? "bg-neutral-950 font-medium text-white"
                    : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <svg
                    className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-neutral-300" : "text-neutral-400"}`}
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    {isReadme ? (
                      <path
                        d="M3.5 3h9v10h-9zM5.5 6h5M5.5 8.5h5M5.5 11h3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <path
                        d="M4 2.5h5.5L12.5 5.5V13.5H4zM9.5 2.5V5.5H12.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                  <span className="truncate">{child.name}</span>
                </span>
                {child.version && child.version > 1 && (
                  <span
                    className={`shrink-0 rounded px-1 py-0.5 font-mono text-[10px] ${
                      isActive ? "bg-white/15 text-neutral-200" : "bg-neutral-100 text-neutral-500"
                    }`}
                  >
                    v{child.version}
                  </span>
                )}
              </Link>
            </li>
          );
        }

        const isCollapsed = collapsed.has(child.key);

        return (
          <li key={child.key} className="pt-0.5">
            <button
              type="button"
              onClick={() => onToggle(child.key)}
              aria-expanded={!isCollapsed}
              style={{ paddingLeft: 8 + depth * 14 }}
              className="flex w-full items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-left text-[12px] font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <svg
                  className={`h-3 w-3 shrink-0 text-neutral-400 transition-transform ${
                    isCollapsed ? "" : "rotate-90"
                  }`}
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  aria-hidden="true"
                >
                  <path d="M6 4.5 10 8l-4 3.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="truncate">{child.name}/</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-neutral-400">
                {child.fileCount}
              </span>
            </button>
            {!isCollapsed && (
              <TreeBranch
                node={child}
                brand={brand}
                selected={selected}
                depth={depth + 1}
                collapsed={collapsed}
                onToggle={onToggle}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function FileTree({
  brand,
  files,
  selected,
}: {
  brand: string;
  files: FileEntry[];
  selected?: string;
}) {
  const root = useMemo(() => buildTree(files), [files]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [prevSelected, setPrevSelected] = useState(selected);

  // Expand the folders that contain a newly selected File.
  if (selected !== prevSelected) {
    setPrevSelected(selected);
    if (selected && [...collapsed].some((key) => selected.startsWith(`${key}/`))) {
      setCollapsed(new Set([...collapsed].filter((key) => !selected.startsWith(`${key}/`))));
    }
  }

  const handleToggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <TreeBranch
      node={root}
      brand={brand}
      selected={selected}
      depth={0}
      collapsed={collapsed}
      onToggle={handleToggle}
    />
  );
}

export function McpUrlFooter({ mcpUrl }: { mcpUrl: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500">
          MCP endpoint
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="rounded border border-neutral-200 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-neutral-700 transition-colors hover:border-neutral-900 hover:text-neutral-950"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <code className="mt-1.5 block truncate font-mono text-[11px] text-neutral-700" title={mcpUrl}>
        {mcpUrl}
      </code>
    </div>
  );
}
