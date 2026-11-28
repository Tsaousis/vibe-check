import Link from "next/link";
import type { ReactNode } from "react";

interface InlineMarkdownProps {
  text: string;
  brand?: string;
  availablePaths?: string[];
}

const TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*\s][^*]*\*)/g;

/** Renders bold, italic, inline code (clickable if it matches a Brand home File path), and links. */
export function InlineMarkdown({ text, brand, availablePaths = [] }: InlineMarkdownProps) {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  for (const match of text.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }

    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={keyIdx++} className="font-semibold text-neutral-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      const code = token.slice(1, -1);
      const exactPath = availablePaths.includes(code) ? code : undefined;
      if (brand && exactPath) {
        parts.push(
          <Link
            key={keyIdx++}
            href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(exactPath)}`}
            className="rounded border border-neutral-200 bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.84em] text-neutral-900 underline decoration-neutral-300 underline-offset-2 transition-colors hover:border-neutral-900 hover:bg-white"
          >
            {code}
          </Link>,
        );
      } else {
        parts.push(
          <code
            key={keyIdx++}
            className="rounded border border-neutral-200/80 bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.84em] text-neutral-800"
          >
            {code}
          </code>,
        );
      }
    } else if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (/^https?:\/\//i.test(href)) {
          parts.push(
            <a
              key={keyIdx++}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-neutral-400 underline-offset-2 transition-colors hover:text-black hover:decoration-black"
            >
              {label}
            </a>,
          );
        } else if (brand && availablePaths.includes(href)) {
          parts.push(
            <Link
              key={keyIdx++}
              href={`/brands/${encodeURIComponent(brand)}?path=${encodeURIComponent(href)}`}
              className="underline decoration-neutral-400 underline-offset-2 transition-colors hover:text-black hover:decoration-black"
            >
              {label}
            </Link>,
          );
        } else {
          parts.push(label);
        }
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={keyIdx++} className="italic text-neutral-800">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      parts.push(token);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts}</>;
}
