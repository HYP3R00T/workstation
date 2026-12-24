// Saves a conversation as Markdown, or as one HTML file with its pictures and diagrams in it. Core writes the Markdown
// and takes the secrets out; the page made from it here has no scripts and loads nothing.
import type { ExportedConversation } from "@workstation/protocol";
import type { Options } from "react-markdown";
import { read } from "@/lib/api.ts";
import { withMaths } from "@/lib/maths.ts";
import { drawDiagram } from "./Diagram.tsx";

export type ExportFormat = "markdown" | "html";

const PICTURE = /!\[Picture\]\((picture:(\d+)\/(\d+))\)/g;
const DIAGRAM = /^```mermaid\n([\s\S]*?)\n```$/gm;

const STYLE = `
:root{color-scheme:light dark}
body{margin:0 auto;max-width:46rem;padding:3rem 1.25rem;font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:1.6rem;line-height:1.3}
h2{margin:2.5rem 0 .5rem;font-size:.8rem;font-weight:600;opacity:.65}
pre,code{font-family:ui-monospace,monospace;font-size:.88em}
pre{overflow-x:auto;padding:.9rem 1rem;border-radius:.5rem;background:rgb(128 128 128/.12)}
table{border-collapse:collapse;display:block;overflow-x:auto}
th,td{padding:.35rem .75rem;border-bottom:1px solid rgb(128 128 128/.3);text-align:left;vertical-align:top}
blockquote{margin:0;padding-left:1rem;border-left:3px solid rgb(128 128 128/.4)}
img{max-width:100%;border-radius:.5rem}
em{opacity:.75}
`;

const escaped = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

function save(name: string, type: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function page(
  id: number,
  { title, markdown }: ExportedConversation,
): Promise<string> {
  const [{ renderToStaticMarkup }, { default: ReactMarkdown }, gfm, maths] =
    await Promise.all([
      import("react-dom/server"),
      import("react-markdown"),
      import("remark-gfm"),
      import("@/lib/markdown-maths.ts"),
    ]);
  const pictures = new Map<string, string>();
  for (const [, url, item, n] of markdown.matchAll(PICTURE)) {
    const sent = await fetch(
      `/api/conversations/${id}/messages/${item}/images/${n}`,
    );
    if (sent.ok && url !== undefined)
      pictures.set(url, await dataUrl(await sent.blob()));
  }
  const diagrams = new Map<string, string>();
  for (const [, text] of markdown.matchAll(DIAGRAM))
    if (text !== undefined && !diagrams.has(text))
      await drawDiagram(text, false).then(
        ({ url }) => diagrams.set(text, url),
        () => {},
      );
  const components: Options["components"] = {
    pre: ({ children }) => {
      const code = (
        children as { props?: { className?: string; children?: unknown } }
      )?.props;
      const drawn =
        code?.className === "language-mermaid"
          ? diagrams.get(String(code.children).trimEnd())
          : undefined;
      return drawn === undefined ? (
        <pre>{children}</pre>
      ) : (
        <img src={drawn} alt="Diagram" />
      );
    },
  };
  const body = renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[gfm.default, ...maths.remarkMaths]}
      rehypePlugins={maths.rehypeMathml}
      components={components}
      urlTransform={(url) =>
        pictures.get(url) ?? (/^(https?:|mailto:|#)/i.test(url) ? url : "")
      }
    >
      {withMaths(markdown) ?? markdown}
    </ReactMarkdown>,
  );
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${escaped(title)}</title>
<style>${STYLE}</style>
<main>${body}</main>
</html>
`;
}

/** Resolves to a problem to show, or undefined once the file is handed to the browser. */
export async function exportConversation(
  id: number,
  format: ExportFormat,
): Promise<string | undefined> {
  const made = await read<ExportedConversation>(
    `/api/conversations/${id}/export`,
  );
  if (made === undefined) return "The conversation could not be exported.";
  if (format === "markdown")
    save(
      `${made.name}.md`,
      "text/markdown",
      made.markdown.replace(PICTURE, "*Picture*"),
    );
  else {
    const html = await page(id, made).catch(() => undefined);
    if (html === undefined) return "The page could not be made.";
    save(`${made.name}.html`, "text/html", html);
  }
  return undefined;
}
