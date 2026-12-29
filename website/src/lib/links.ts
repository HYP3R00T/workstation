// Links between the pages of docs/ are links between files, so that they work on GitHub and in an editor too. Here they
// become the website's own addresses.

import { posix } from "node:path";
import { REPOSITORY } from "../site.ts";
import { isShown } from "./groups.ts";

/** What a link in a page leads to: `path` is the page's, and `file` the one it names, both from the repository's root. */
export const fileOf = (link: string, path: string) => {
  const [to = "", anchor] = link.split("#");
  return {
    file: to === "" ? path : posix.join(posix.dirname(path), to),
    anchor,
  };
};

/** Whether a link names a file and not an address. */
export const isToFile = (link: string) => !/^([a-z]+:|\/)/i.test(link);

/** The address on the website, or on GitHub for a file that is not on it. */
export const addressFor = (link: string, path: string) => {
  if (link.startsWith("#") || !isToFile(link)) return link;
  const { file, anchor } = fileOf(link, path);
  const page = /^docs\/(.+)\.md$/.exec(file)?.[1];
  const address =
    page !== undefined && isShown(`${page}.md`)
      ? `/docs/${page}/`
      : `${REPOSITORY}/blob/main/${file}`;
  return anchor === undefined ? address : `${address}#${anchor}`;
};
