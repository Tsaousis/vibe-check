import Link from "next/link";
import type { FileEntry } from "@/domain";

interface Node {
  name: string;
  path?: string;
  children: Map<string, Node>;
}

function buildTree(files: FileEntry[]): Node {
  const root: Node = { name: "", children: new Map() };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((part, i) => {
      if (!node.children.has(part)) node.children.set(part, { name: part, children: new Map() });
      node = node.children.get(part)!;
      if (i === parts.length - 1) node.path = f.path;
    });
  }
  return root;
}

function sortNodes(nodes: Node[]): Node[] {
  // Files before folders at each level, README first.
  return nodes.sort((a, b) => {
    if (a.name === "README.md") return -1;
    if (b.name === "README.md") return 1;
    const af = a.path ? 0 : 1;
    const bf = b.path ? 0 : 1;
    return af - bf || a.name.localeCompare(b.name);
  });
}

function Tree({ node, brand, selected, depth }: { node: Node; brand: string; selected?: string; depth: number }) {
  return (
    <ul>
      {sortNodes([...node.children.values()]).map((child) => (
        <li key={child.name}>
          {child.path ? (
            <Link
              href={`/brands/${brand}?path=${encodeURIComponent(child.path)}`}
              className={`block rounded px-2 py-1 text-sm ${child.path === selected ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"}`}
              style={{ paddingLeft: 8 + depth * 14 }}
            >
              {child.name}
            </Link>
          ) : (
            <>
              <div className="px-2 py-1 text-sm text-neutral-400" style={{ paddingLeft: 8 + depth * 14 }}>
                {child.name}/
              </div>
              <Tree node={child} brand={brand} selected={selected} depth={depth + 1} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function FileTree({ brand, files, selected }: { brand: string; files: FileEntry[]; selected?: string }) {
  return <Tree node={buildTree(files)} brand={brand} selected={selected} depth={0} />;
}
