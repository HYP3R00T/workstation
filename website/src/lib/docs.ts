// The documentation's pages in the order they are read, for the menu, the overview and the links at the end of a page.

import { type CollectionEntry, getCollection } from "astro:content";
import { folderOf, GROUPS } from "./groups.ts";

export type DocsPage = CollectionEntry<"docs">;

export const docsGroups = async () => {
  const pages = await getCollection("docs");
  return Object.entries(GROUPS)
    .map(([folder, group]) => ({
      ...group,
      pages: pages
        .filter(({ id }) => folderOf(id) === folder)
        .sort((a, b) => a.data.order - b.data.order),
    }))
    .filter((group) => group.pages.length > 0);
};

export const docsPages = async (): Promise<DocsPage[]> =>
  (await docsGroups()).flatMap(({ pages }) => pages);

export const addressOf = ({ id }: Pick<DocsPage, "id">) => `/docs/${id}/`;
