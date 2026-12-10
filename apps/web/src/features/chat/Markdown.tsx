// The agent's answers as Markdown (GitHub flavour), with code blocks that have a language label, a copy button and
// highlighting. The highlighter loads on first use, so pages without code do not pay for it.
import { CheckIcon, CopyIcon } from "lucide-react";
import { type ComponentProps, memo, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Highlighter = (code: string, lang: string) => Promise<string>;
let highlighter: Promise<Highlighter> | undefined;

function loadHighlighter(): Promise<Highlighter> {
  highlighter ??= import("shiki").then(
    ({ codeToHtml, bundledLanguages }) =>
      (code, lang) =>
        codeToHtml(code, {
          lang: lang in bundledLanguages ? lang : "text",
          themes: { light: "github-light", dark: "github-dark" },
          defaultColor: false,
        }),
  );
  return highlighter;
}

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [html, setHtml] = useState<string>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    void loadHighlighter()
      .then((highlight) => highlight(code, lang))
      .then((result) => {
        if (live) setHtml(result);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [code, lang]);
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="group/code my-3 overflow-hidden rounded-lg border bg-muted/40 text-[13px]">
      <div className="flex h-8 items-center justify-between border-b px-3 text-xs text-muted-foreground">
        <span className="font-mono">{lang || "text"}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Copied" : "Copy code"}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-background hover:text-foreground"
        >
          {copied ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <CopyIcon className="size-3.5" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {html === undefined ? (
        <pre className="overflow-x-auto p-3 font-mono leading-relaxed">
          <code>{code}</code>
        </pre>
      ) : (
        <div
          className="code-html overflow-x-auto font-mono leading-relaxed [&_pre]:bg-transparent! [&_pre]:p-3"
          // The highlighter escapes the code; this is its own HTML.
          // biome-ignore lint/security/noDangerouslySetInnerHtml: shiki output
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}

const components: ComponentProps<typeof ReactMarkdown>["components"] = {
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const match = /language-([\w+-]+)/.exec(className ?? "");
    const text = String(children ?? "");
    const block = match !== null || text.includes("\n");
    if (!block) {
      return (
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]">
          {children}
        </code>
      );
    }
    return <CodeBlock code={text.replace(/\n$/, "")} lang={match?.[1] ?? ""} />;
  },
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-primary underline underline-offset-2"
    >
      {children}
    </a>
  ),
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
