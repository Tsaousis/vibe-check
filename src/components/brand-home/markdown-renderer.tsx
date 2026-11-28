"use client";

import { useState } from "react";
import { resolveAssetUrl, type MarkdownBlock } from "@/lib/brand-home-parser";
import { ConfidenceDot } from "./confidence-dot";
import { InlineMarkdown } from "./inline-markdown";
import { RuleList } from "./rule-list";
import { SourceChips } from "./source-chips";

interface MarkdownRendererProps {
  blocks: MarkdownBlock[];
  brand: string;
  availablePaths: string[];
  skipFirstH1?: boolean;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
      <div className="flex items-center justify-between border-b border-neutral-200 bg-white px-3.5 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-400">
          {language}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="font-mono text-[11px] text-neutral-500 transition-colors hover:text-neutral-900"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-neutral-800">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  blocks,
  brand,
  availablePaths,
  skipFirstH1 = false,
}: MarkdownRendererProps) {
  let skippedH1 = false;

  return (
    <div className="space-y-6">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          if (skipFirstH1 && block.level === 1 && !skippedH1) {
            skippedH1 = true;
            return null;
          }
          if (block.level === 1) {
            return (
              <h1 key={idx} className="text-3xl font-semibold tracking-tight text-neutral-900">
                {block.text}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2
                key={idx}
                className="border-b border-neutral-200 pb-2 pt-2 text-xs font-semibold uppercase tracking-wider text-neutral-500"
              >
                {block.text}
              </h2>
            );
          }
          if (block.level === 3) {
            return (
              <h3 key={idx} className="pt-1 text-base font-semibold text-neutral-900">
                {block.text}
              </h3>
            );
          }
          return (
            <h4 key={idx} className="text-sm font-semibold text-neutral-800">
              {block.text}
            </h4>
          );
        }

        if (block.type === "paragraph") {
          const isSourced = block.sources.length > 0;
          return (
            <div key={idx} className="space-y-2">
              <div className="flex items-start gap-2.5">
                {isSourced && (
                  <span className="mt-2 shrink-0">
                    <ConfidenceDot confidence={block.confidence} />
                  </span>
                )}
                <p className="text-[15px] leading-relaxed text-neutral-800">
                  <InlineMarkdown text={block.text} brand={brand} availablePaths={availablePaths} />
                </p>
              </div>
              {isSourced && (
                <div className="pl-5">
                  <SourceChips sources={block.sources} />
                </div>
              )}
            </div>
          );
        }

        if (block.type === "blockquote") {
          return (
            <blockquote
              key={idx}
              className="rounded-r-xl border-l-2 border-neutral-900 bg-neutral-50 px-5 py-3.5"
            >
              <p className="text-base font-medium leading-relaxed text-neutral-900">
                <InlineMarkdown text={block.text} brand={brand} availablePaths={availablePaths} />
              </p>
              {block.sources.length > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <ConfidenceDot confidence={block.confidence} />
                  <SourceChips sources={block.sources} />
                </div>
              )}
            </blockquote>
          );
        }

        if (block.type === "list") {
          const hasSourcedItems = block.items.some((item) => item.sources.length > 0);
          if (hasSourcedItems) {
            return (
              <RuleList
                key={idx}
                rules={block.items}
                brand={brand}
                availablePaths={availablePaths}
                ordered={block.ordered}
              />
            );
          }
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={idx}
              className={`space-y-2 pl-5 text-[14.5px] leading-relaxed text-neutral-800 ${
                block.ordered ? "list-decimal" : "list-disc"
              }`}
            >
              {block.items.map((item, i) => (
                <li key={i} className="pl-1 marker:text-neutral-400">
                  <InlineMarkdown text={item.text} brand={brand} availablePaths={availablePaths} />
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === "table") {
          return (
            <div key={idx} className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50">
                    {block.headers.map((header, hi) => (
                      <th
                        key={hi}
                        className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-neutral-500"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {block.rows.map((row, ri) => (
                    <tr key={ri} className="align-top">
                      {row.cells.map((cell, ci) => (
                        <td key={ci} className="px-4 py-3 text-neutral-800">
                          <InlineMarkdown text={cell} brand={brand} availablePaths={availablePaths} />
                          {ci === row.cells.length - 1 && row.sources.length > 0 && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <ConfidenceDot confidence={row.confidence} />
                              <SourceChips sources={row.sources} />
                            </div>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === "code") {
          return <CodeBlock key={idx} language={block.language} code={block.code} />;
        }

        if (block.type === "image") {
          const url = resolveAssetUrl(brand, block.rawPath);
          return (
            <figure
              key={idx}
              className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50"
            >
              <div className="flex items-center justify-center p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={block.alt}
                  className="max-h-96 w-auto rounded-lg object-contain"
                />
              </div>
              {(block.alt || block.rawPath) && (
                <figcaption className="flex items-center justify-between border-t border-neutral-200 bg-white px-4 py-2 text-xs text-neutral-500">
                  <span className="font-medium text-neutral-800">{block.alt || "Asset"}</span>
                  <span className="font-mono text-[11px] text-neutral-400">{block.rawPath}</span>
                </figcaption>
              )}
            </figure>
          );
        }

        if (block.type === "hr") {
          return <hr key={idx} className="border-neutral-200" />;
        }

        return null;
      })}
    </div>
  );
}
