// Each link from a page of the website's documentation to another leads to a page, and to a heading on it, that exist.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";

const DOCS = join(import.meta.dirname, "../website/src/content/docs");

/** As Astro makes it of a heading's words. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

const pages = new Map(
  globSync("**/*.md", { cwd: DOCS }).map((file) => {
    // Code can hold what looks like a heading or a link.
    const text = readFileSync(join(DOCS, file), "utf8").replace(
      /^ *(`{3,}).*?^ *\1$/gms,
      "",
    );
    const headings = [...text.matchAll(/^#{2,} (.+)$/gm)];
    return [
      file.replace(/\.md$/, ""),
      { text, anchors: headings.map(([, words = ""]) => anchorOf(words)) },
    ];
  }),
);

test("links in the website's documentation lead somewhere", () => {
  let links = 0;
  const broken: string[] = [];
  for (const [id, { text, anchors }] of pages)
    for (const [, link = ""] of text.matchAll(/\]\(((?:\/|#)[^)\s]*)\)/g)) {
      links += 1;
      const [, page, anchor] =
        /^(?:\/docs\/(?:([\w/-]+)\/)?)?(?:#(.+))?$/.exec(link) ?? [];
      const there = link.startsWith("#")
        ? anchors
        : page === undefined
          ? link === "/docs/"
            ? []
            : undefined
          : pages.get(page)?.anchors;
      if (!there || (anchor !== undefined && !there.includes(anchor)))
        broken.push(`${id}.md: ${link}`);
    }
  assert.ok(links > 0);
  assert.deepEqual(broken, []);
});
