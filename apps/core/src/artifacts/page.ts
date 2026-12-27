// An artifact's page as it is sent to a frame of the app: as the agent wrote it, with what lets the person point at
// things in it, or a document laid out from the Markdown the agent wrote. It is served apart (http/apart.ts): no network, no session, no reach into the app.
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";

/** The app around it adds the code for pointing (in-page-pick.js) when the person first points. */
const BRIDGE = `addEventListener("message",(event)=>{if(event.source!==parent||!("pick" in Object(event.data)))return;const {code,pick}=event.data;
if(code){const script=document.createElement("script");script.textContent=code;document.head.append(script);script.remove()}
globalThis.workstationPick?.(pick?(part)=>parent.postMessage({part:part??null},"*"):undefined)});
addEventListener("keydown",(event)=>{if(event.key==="Escape"&&!event.defaultPrevented)parent.postMessage({escape:true},"*")});
addEventListener("click",(event)=>{const link=event.target.closest?.("a[href]");
if(!link||event.defaultPrevented||!/^(https?|mailto):/.test(link.href))return;event.preventDefault();parent.postMessage({open:link.href},"*")});
if(parent!==window)parent.postMessage({ready:true},"*");`;

/** `html` and Core's own script. A link out of it is for the app to open, or not. */
export const artifactPage = (html: string): string =>
  `${/^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(html) ? "" : "<!doctype html>"}${html}\n<script>${BRIDGE}</script>`;

const colors = (dark: boolean): string =>
  dark
    ? "--page:#121214;--text:#e6e6e9;--quiet:#a0a0a8;--line:#34343a;--soft:#1e1e22;--link:#8ab4ff;color-scheme:dark"
    : "--page:#fff;--text:#1c1c1f;--quiet:#5f5f68;--line:#dcdce1;--soft:#f3f3f5;--link:#1d55c4;color-scheme:light";

const STYLE = `body{margin:0;background:var(--page);color:var(--text);font:16px/1.65 system-ui,sans-serif;overflow-wrap:break-word}
main{max-width:44rem;margin:0 auto;padding:2.5rem 1.5rem 4rem}main>:first-child{margin-top:0}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:2em 0 .6em;text-wrap:balance}h1{font-size:2rem;margin-bottom:.8em}h2{font-size:1.4rem}h3{font-size:1.12rem}h4,h5,h6{font-size:1rem}
p,ul,ol,blockquote,pre,table{margin:0 0 1.1em}ul,ol{padding-left:1.5em}li{margin:.3em 0}li>ul,li>ol{margin:.3em 0}li:has(>input,>p>input){list-style:none;margin-left:-1.4em}
a{color:var(--link);text-underline-offset:2px}img{max-width:100%;height:auto}hr{border:0;border-top:1px solid var(--line);margin:2.2em 0}
blockquote{margin-inline:0;padding-left:1em;border-left:3px solid var(--line);color:var(--quiet)}
code{font:.88em ui-monospace,monospace;background:var(--soft);padding:.15em .35em;border-radius:4px}pre{background:var(--soft);padding:.9em 1.1em;border-radius:8px;overflow-x:auto;line-height:1.5}pre code{background:none;padding:0}
table{display:block;overflow-x:auto;border-collapse:collapse;font-size:.94em}th,td{padding:.5em .9em .5em 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;min-width:4rem}th{color:var(--quiet);font-weight:600}
.footnotes{margin-top:3em;border-top:1px solid var(--line);font-size:.9em;color:var(--quiet)}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@page{margin:20mm}@media print{main{max-width:none;padding:0}body{font-size:11pt}pre{white-space:pre-wrap}h1,h2,h3,h4{break-after:avoid}pre,blockquote,tr,img{break-inside:avoid}}`;

const escaped = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** Gives each heading the name that GitHub does, for the links of a table of contents. */
function named(html: string): string {
  const seen = new Map<string, number>();
  return html.replace(
    /<(h[1-6])>(.*?)<\/\1>/gs,
    (_, tag: string, inside: string) => {
      const name = inside
        .replaceAll(/<[^>]*>|&\w+;/g, "")
        .trim()
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
        .replaceAll(/\s/g, "-");
      const times = seen.get(name) ?? 0;
      seen.set(name, times + 1);
      return `<${tag} id="${times === 0 ? name : `${name}-${times}`}">${inside}</${tag}>`;
    },
  );
}

/** A document from its Markdown (GitHub's kind). HTML in it is shown as text, so nothing in it runs. */
export function documentPage(
  text: string,
  title: string,
  dark: boolean,
): string {
  const body = micromark(text.replace(/^---\n.*?\n---\n/s, ""), {
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()],
  });
  return artifactPage(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escaped(title)}</title><style>:root{${colors(dark)}}@media print{:root{${colors(false)}}}${STYLE}</style><main>${named(body)}</main></html>`,
  );
}
