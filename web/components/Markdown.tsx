"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { copyText } from "./api";
import { toast } from "./ui/toast";

/** Markdown with GitHub flavour: tables, task lists, links, headings, and code blocks with a copy button. */
function CodeBlock({ children, lang }: { children: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-codeblock">
      <div className="md-codebar">
        <span>{lang || "text"}</span>
        <button type="button" onClick={async () => { if (await copyText(children)) { setCopied(true); setTimeout(() => setCopied(false), 1200); } else toast.error("Couldn’t copy code"); }}>
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="md-pre"><code>{children}</code></pre>
    </div>
  );
}
export function Markdown({ text, hideImages = false }: { text: string; hideImages?: boolean }) {
  return (
    <ReactMarkdown
      disallowedElements={hideImages ? ["img"] : undefined}
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
        pre: ({ children }) => <>{children}</>,
        code: ({ className, children }) => {
          const lang = /language-(\w+)/.exec(className ?? "")?.[1];
          const raw = String(children ?? "");
          if (lang || raw.includes("\n")) return <CodeBlock lang={lang}>{raw.replace(/\n$/, "")}</CodeBlock>;
          return <code className="md-code">{children}</code>;
        },
        table: ({ children }) => <div className="md-table"><table>{children}</table></div>,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
