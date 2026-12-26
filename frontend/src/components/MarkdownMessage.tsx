"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="prose-sm max-w-none break-words text-sm leading-relaxed text-zinc-900 dark:text-zinc-100 space-y-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-2 mb-1">{children}</h3>,
          h2: ({ children }) => <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mt-2 mb-1">{children}</h4>,
          h3: ({ children }) => <h5 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mt-1.5 mb-0.5">{children}</h5>,
          p: ({ children }) => <p className="my-1 last:mb-0 first:mt-0">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 my-1.5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 my-1.5 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-zinc-950 dark:text-white">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          hr: () => <hr className="border-zinc-200 dark:border-zinc-700 my-2" />,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-twiggy-500 pl-3 text-zinc-600 dark:text-zinc-400 italic my-2">
              {children}
            </blockquote>
          ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (isBlock) {
              return (
                <pre className="bg-zinc-900 dark:bg-zinc-950 text-zinc-100 rounded-xl p-3 overflow-x-auto text-xs my-2 font-mono">
                  <code className={className} {...props}>
                    {children}
                  </code>
                </pre>
              );
            }
            return (
              <code
                className="bg-white/90 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-twiggy-700 dark:text-twiggy-500 px-1.5 py-0.5 rounded-md text-[12px] font-mono"
                {...props}
              >
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900">
              <table className="min-w-full divide-y divide-zinc-200 dark:divide-zinc-700 text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">{children}</thead>,
          tbody: ({ children }) => <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{children}</tbody>,
          th: ({ children }) => (
            <th className="px-3 py-2 text-left font-semibold whitespace-nowrap">{children}</th>
          ),
          td: ({ children }) => <td className="px-3 py-1.5 text-zinc-800 dark:text-zinc-200 whitespace-nowrap">{children}</td>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-twiggy-600 dark:text-twiggy-500 underline hover:text-twiggy-700"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
