// The agent's answers as Markdown (GitHub flavour), with code in shadcn/ui's Code Block: a language label, a copy
// button and highlighting. Each language's grammar loads on first use, so pages without code do not pay for it.

import { type ComponentProps, memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block.tsx";
import { useHighlightedCode } from "@/hooks/use-highlighted-code.ts";

/** A fenced code block: shadcn/ui's Code Block, highlighted line by line as it streams. */
export function MarkdownCode({ code, lang }: { code: string; lang: string }) {
  const lines = useHighlightedCode(code, lang || "text");
  return (
    <CodeBlock size="sm" className="my-3">
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono font-normal text-muted-foreground">
          {lang || "text"}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line is its position in the code
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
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
    return (
      <MarkdownCode code={text.replace(/\n$/, "")} lang={match?.[1] ?? ""} />
    );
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
