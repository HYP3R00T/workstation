// The index of the search: every page and every section of one, as plain text.

import { render } from "astro:content";
import { addressOf, docsPages } from "../lib/docs.ts";
import type { Found } from "../lib/found.ts";

/** Markdown without its marks, as a reader would say it. */
const plain = (markdown: string) =>
  markdown
    .replace(/^```.*$/gm, "")
    .replace(/^\|[\s|:-]+\|$/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*|>]|^#+ |^- /gm, " ")
    .replace(/\s+/g, " ")
    .trim();

export const GET = async () => {
  const pages = await docsPages();
  const all = await Promise.all(
    pages.map(async (page): Promise<Found[]> => {
      const { headings } = await render(page);
      const sections = headings.filter(({ depth }) => depth === 2);
      const [start = "", ...texts] = (page.body ?? "").split(/^## .*$/m);
      return [
        {
          id: addressOf(page),
          page: page.data.title,
          heading: "",
          text: `${page.data.description} ${plain(start)}`,
        },
        ...sections.map(({ slug, text }, index) => ({
          id: `${addressOf(page)}#${slug}`,
          page: page.data.title,
          heading: text,
          text: plain(texts[index] ?? ""),
        })),
      ];
    }),
  );
  return Response.json(all.flat());
};
