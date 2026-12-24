// The agent's answers as Markdown (GitHub flavour), with code in shadcn/ui's Code Block: a language label, a copy
// button and highlighting. Each language's grammar loads on first use, so pages without code do not pay for it; maths and
// diagrams load the same way.

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@workstation/ui";
import { type ComponentProps, memo, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { looksLikeFile, pathOfLink } from "@/lib/file-kinds.ts";
import { withMaths } from "@/lib/maths.ts";
import { useHighlightedCode } from "@/lib/use-highlighted-code.ts";
import { notify } from "@/state/notice.ts";
import { openPreview, previewOfLink } from "@/state/previews.ts";
import { useOpenFile } from "@/state/viewed-file.ts";
import { Diagram } from "./Diagram.tsx";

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
    <button
      type="button"
      onClick={() => open(pathOfLink(children))}
      className={`${cls} cursor-pointer underline decoration-dotted underline-offset-2 hover:bg-accent`}
    >
      {children}
    </button>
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
  // At either of Workstation's addresses, so the app does not take it for a link to a browser.
  const preview = href === undefined ? undefined : previewOfLink(href);
  if (preview !== undefined)
    return (
      <button
        type="button"
        onClick={() =>
          void openPreview(preview).then(({ problem, link }) => {
            if (problem !== undefined) notify({ text: problem, isError: true });
            else if (link !== undefined) window.location.assign(link);
          })
        }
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
    const code = text.replace(/\n$/, "");
    const shown = <MarkdownCode code={code} lang={match?.[1] ?? ""} />;
    return match?.[1] === "mermaid" ? (
      <Diagram text={code}>{shown}</Diagram>
    ) : (
      shown
    );
  },
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
};

type Maths = typeof import("@/lib/markdown-maths.ts");
let loadedMaths: Maths | undefined;

/** The maths plugins once an answer needs them; until they are here, its formulas show as written. */
function useMaths(needed: boolean): Maths | undefined {
  const [maths, setMaths] = useState(loadedMaths);
  useEffect(() => {
    if (!needed || maths !== undefined) return;
    let live = true;
    void import("@/lib/markdown-maths.ts").then(
      (module) => {
        loadedMaths = module;
        if (live) setMaths(module);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [needed, maths]);
  return needed ? maths : undefined;
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const formulas = useMemo(() => withMaths(text), [text]);
  const maths = useMaths(formulas !== undefined);
  return (
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={
          maths === undefined ? [remarkGfm] : [remarkGfm, ...maths.remarkMaths]
        }
        rehypePlugins={maths?.rehypeMaths ?? []}
        components={components}
      >
        {maths === undefined ? text : (formulas ?? text)}
      </ReactMarkdown>
    </div>
  );
});
