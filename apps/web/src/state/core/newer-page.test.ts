import assert from "node:assert/strict";
import { test } from "vitest";
import { filesOf } from "./newer-page.ts";

const page = (script: string, style: string) => `<!doctype html>
<html><head>
<link rel="icon" href="/favicon.svg" />
<script type="module" crossorigin src="/assets/${script}"></script>
<link rel="stylesheet" crossorigin href="/assets/${style}">
</head><body></body></html>`;

test("a page is told apart by its built files, in any order", () => {
  const one = filesOf(page("index-a.js", "index-a.css"));
  assert.equal(one, "/assets/index-a.css /assets/index-a.js");
  assert.equal(
    filesOf(
      '<link href="/assets/index-a.css"><script src="/assets/index-a.js"></script>',
    ),
    one,
  );
  assert.notEqual(filesOf(page("index-b.js", "index-a.css")), one);
  assert.notEqual(filesOf(page("index-a.js", "index-b.css")), one);
});

test("the dev server's page and a refusal have none", () => {
  assert.equal(filesOf('<script type="module" src="/src/main.tsx">'), "");
  assert.equal(filesOf("The browser version of Workstation is off."), "");
});
