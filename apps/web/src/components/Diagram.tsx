// A Mermaid diagram from an answer, drawn as a picture: nothing in it can run, follow a link or reach the page. The
// drawing code loads with the first diagram, and each kind of diagram with its first use.
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  IconButton,
} from "@workstation/ui";
import { CodeIcon, WorkflowIcon } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { activeTheme, onThemeChange } from "@/lib/theme.ts";

/** Waits for the text to stop growing before drawing it. */
const PAUSE = 250;

export async function drawDiagram(
  text: string,
  dark: boolean,
): Promise<{ url: string; width: number }> {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    theme: dark ? "dark" : "neutral",
    securityLevel: "strict",
  });
  const { svg } = await mermaid.render("diagram", text);
  const width = /viewBox="\S+ \S+ (\S+) /.exec(svg)?.[1];
  return {
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: Number(width) || 600,
  };
}

/** `children` is the diagram's text as code: shown until it is drawn, when it cannot be, and on demand. */
export function Diagram({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const dark = useSyncExternalStore(
    onThemeChange,
    () => activeTheme().mode === "dark",
  );
  const [drawn, setDrawn] = useState<{ url: string; width: number }>();
  const [asCode, setAsCode] = useState(false);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      drawDiagram(text, dark).then(
        (next) => live && setDrawn(next),
        () => live && setDrawn(undefined),
      );
    }, PAUSE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, dark]);
  if (drawn === undefined) return children;
  return (
    <CodeBlock size="sm" className="my-3">
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono font-normal text-muted-foreground">
          mermaid
        </CodeBlockTitle>
        <CodeBlockActions>
          <IconButton
            label={asCode ? "Show the diagram" : "Show the code"}
            onClick={() => setAsCode(!asCode)}
          >
            {asCode ? <WorkflowIcon /> : <CodeIcon />}
          </IconButton>
          <CodeBlockCopyButton value={text} />
        </CodeBlockActions>
      </CodeBlockHeader>
      {asCode ? (
        <pre className="overflow-x-auto p-4 font-mono text-xs">{text}</pre>
      ) : (
        <div className="overflow-x-auto p-4">
          <img
            src={drawn.url}
            alt="Diagram"
            style={{ width: drawn.width }}
            className="mx-auto max-w-full"
          />
        </div>
      )}
    </CodeBlock>
  );
}
