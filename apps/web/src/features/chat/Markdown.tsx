// The agent's answers as Markdown (GitHub flavour), with code in shadcn/ui's Code Block: a language label, a copy
// button and highlighting. Each language's grammar loads on first use, so pages without code do not pay for it.

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  Hint,
} from "@workstation/ui";
import { type ComponentProps, memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { looksLikeFile, pathOfLink } from "@/features/files/kinds.ts";
import { useOpenFile } from "@/features/files/viewer.tsx";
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

/** Inline code; one that names a file of the project opens it in the viewer. */
function InlineCode({ children }: { children: string }) {
  const open = useOpenFile();
  const cls = "rounded bg-muted px-1 py-0.5 font-mono text-[0.88em]";
  if (open === undefined || !looksLikeFile(children))
    return <code className={cls}>{children}</code>;
  return (
    <Hint
      label={`Open ${children}`}
      render={
        <button
          type="button"
          onClick={() => open(pathOfLink(children))}
          className={`${cls} cursor-pointer underline decoration-dotted underline-offset-2 hover:bg-accent`}
        />
      }
    >
      {children}
    </Hint>
  );
}

/** A link; one to a file of the project (not a web address) opens in the viewer instead of the browser. */
function Link({
  href,
  children,
}: {
  href: string | undefined;
  children: React.ReactNode;
}) {
  const open = useOpenFile();
  const cls = "font-medium text-primary underline underline-offset-2";
  if (open !== undefined && href !== undefined && looksLikeFile(href))
    return (
      <button
        type="button"
        onClick={() => open(pathOfLink(href))}
        className={`${cls} cursor-pointer`}
      >
        {children}
      </button>
    );
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={cls}>
      {children}
    </a>
  );
}

const components: ComponentProps<typeof ReactMarkdown>["components"] = {
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const match = /language-([\w+-]+)/.exec(className ?? "");
    const text = String(children ?? "");
    const block = match !== null || text.includes("\n");
    if (!block) {
      return <InlineCode>{text}</InlineCode>;
    }
    return (
      <MarkdownCode code={text.replace(/\n$/, "")} lang={match?.[1] ?? ""} />
    );
  },
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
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
