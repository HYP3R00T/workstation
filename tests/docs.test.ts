// The documentation in docs/: its links lead to files and headings that exist, what the code says about it does too, and
// the website shows the right part of it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { HIDDEN, isShown } from "../website/src/lib/groups.ts";
import { addressFor, fileOf, isToFile } from "../website/src/lib/links.ts";
import { pageMarkdown } from "../website/src/lib/markdown.ts";

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

/** As GitHub and the website make it of a heading's words. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/\]\([^)]*\)/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
  cwd: ROOT,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file !== "" && existsSync(join(ROOT, file)));

const pages = new Map(
  files
    .filter((file) => /^(docs\/.+|README|AGENTS)\.md$/.test(file))
    .map((file) => {
      // Code can hold what looks like a heading or a link.
      const text = read(file).replace(/^ *(`{3,}).*?^ *\1$/gms, "");
      const headings = [...text.matchAll(/^#{2,} (.+)$/gm)];
      return [
        file,
        { text, anchors: headings.map(([, words = ""]) => anchorOf(words)) },
      ];
    }),
);

const isThere = (file: string, anchor?: string) =>
  existsSync(join(ROOT, file)) &&
  (anchor === undefined || pages.get(file)?.anchors.includes(anchor) !== false);

test("links in the documentation lead to a file and a heading that exist", () => {
  const broken: string[] = [];
  for (const [page, { text }] of pages)
    for (const [, link = ""] of text
      .replace(/`[^`\n]+`/g, "")
      .matchAll(/\]\(([^)\s]+)\)/g)) {
      const { file, anchor } = fileOf(link, page);
      if (isToFile(link) ? !isThere(file, anchor) : link.startsWith("/"))
        broken.push(`${page}: ${link}`);
    }
  assert.ok(pages.size > 30);
  assert.deepEqual(broken, []);
});

test("pages of docs/ that the code names exist", () => {
  const broken: string[] = [];
  for (const file of files) {
    if (/\.(png|svg|jpg|ico|woff2|jar|lock)$|pnpm-lock/.test(file)) continue;
    for (const [, page = "", anchor] of read(file).matchAll(
      /(?<![\w/.-])(docs\/[\w/-]+\.md)(?:#([\w-]+))?/g,
    ))
      if (!isThere(page, anchor)) broken.push(`${file}: ${page}`);
  }
  assert.deepEqual(broken, []);
});

test("the website shows docs/ without the hidden folders", () => {
  for (const file of pages.keys()) {
    if (!file.startsWith("docs/")) continue;
    const path = file.slice("docs/".length);
    const isHidden =
      !path.includes("/") ||
      HIDDEN.some((folder) => path.startsWith(`${folder}/`));
    assert.equal(isShown(path), !isHidden, file);
    if (isHidden) continue;
    const [, front = ""] = /^---\n(.*?)\n---\n/s.exec(read(file)) ?? [];
    for (const field of ["title", "description", "order"])
      assert.match(front, new RegExp(`^${field}: .`, "m"), `${file}: ${field}`);
  }
  assert.throws(() => isShown("nowhere/page.md"), /GROUPS/);
});

test("a link between pages becomes an address", () => {
  const from = "docs/start/install.md";
  assert.equal(addressFor("models.md", from), "/docs/start/models/");
  assert.equal(
    addressFor("../look-up/safety.md#the-fence", from),
    "/docs/look-up/safety/#the-fence",
  );
  assert.equal(addressFor("#open-it", from), "#open-it");
  assert.match(
    addressFor("../designs/later.md", from),
    /^https:\/\/github\.com\/.+\/docs\/designs\/later\.md$/,
  );
});

test("a page as Markdown leads to the Markdown of the others, and leaves code as it is", () => {
  const body = [
    "See [folders](folder.md), [one](../use/memory.md#what-it-costs), [here](#top) and [a plan](../designs/plan.md).",
    "`[x](folder.md)`",
    "```md\n[x](folder.md)\n```",
    "Or [elsewhere](https://example.com/a/).",
  ].join("\n\n");
  assert.equal(
    pageMarkdown(
      { id: "look-up/command", body, data: { title: "T", description: "D." } },
      "https://docs.example.com",
    ),
    [
      "# T",
      "D.",
      "See [folders](https://docs.example.com/docs/look-up/folder.md), [one](https://docs.example.com/docs/use/memory.md#what-it-costs), [here](https://docs.example.com/docs/look-up/command.md#top) and [a plan](https://github.com/HYP3R00T/workstation/blob/main/docs/designs/plan.md).",
      "`[x](folder.md)`",
      "```md\n[x](folder.md)\n```",
      "Or [elsewhere](https://example.com/a/).\n",
    ].join("\n\n"),
  );
});
