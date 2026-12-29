// A page of the documentation as Markdown, for agents and for the button Copy page. Its links lead to the Markdown of
// the other pages, by their whole address, so that they work wherever the text ends up.

import { addressFor } from "./links.ts";

/** Where the Markdown of a page is, from its place in docs/ without `.md`. */
export const markdownAddress = (id: string) => `/docs/${id}.md`;

/** Everything but blocks and pieces of code, which can hold what looks like a link. */
const outsideCode = (text: string, change: (part: string) => string) =>
  text
    .split(/(^ *`{3,}.*?^ *`{3,} *$|`[^`\n]+`)/ms)
    .map((part, at) => (at % 2 === 1 ? part : change(part)))
    .join("");

export const pageMarkdown = (
  page: {
    id: string;
    body?: string | undefined;
    data: { title: string; description: string };
  },
  site: URL | string,
) => {
  const body = outsideCode(page.body?.trim() ?? "", (part) =>
    part.replace(/\]\(([^)\s]+)\)/g, (_, link: string) => {
      const to = link.startsWith("#")
        ? `${markdownAddress(page.id)}${link}`
        : addressFor(link, `docs/${page.id}.md`).replace(
            /^(\/docs\/.+)\/(?=#|$)/,
            "$1.md",
          );
      return `](${new URL(to, site)})`;
    }),
  );
  return `# ${page.data.title}\n\n${page.data.description}\n\n${body}\n`;
};
