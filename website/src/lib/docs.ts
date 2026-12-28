// The documentation's pages in the order they are read, for the menu, the overview and the links at the end of a page.

import { type CollectionEntry, getCollection } from "astro:content";
import { GROUPS } from "./groups.ts";

export type DocsPage = CollectionEntry<"docs">;

export const docsPages = async (): Promise<DocsPage[]> =>
  (await getCollection("docs")).sort(
    (a, b) =>
      GROUPS.indexOf(a.data.group) - GROUPS.indexOf(b.data.group) ||
      a.data.order - b.data.order,
  );

export const docsGroups = async () => {
  const pages = await docsPages();
  return GROUPS.map((name) => ({
    name,
    pages: pages.filter(({ data }) => data.group === name),
  }));
};

export const addressOf = ({ id }: Pick<DocsPage, "id">) => `/docs/${id}/`;
