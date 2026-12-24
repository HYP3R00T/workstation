import assert from "node:assert/strict";
import { test } from "node:test";
import { previewOfLink } from "./previews.ts";

test("a link to a preview of this Workstation is known at either of its addresses", () => {
  for (const port of [5173, 7431])
    assert.equal(
      previewOfLink(`http://127.0.0.1:${port}/#/preview/p4e867efdbd81`),
      "p4e867efdbd81",
    );
  for (const other of [
    "https://example.com/#/preview/p4e867efdbd81",
    // Workstation Dev has a name of its own.
    "http://dev.localhost:5174/#/preview/p4e867efdbd81",
    "http://127.0.0.1:5173/#/preview/",
    "http://127.0.0.1:5173/#/preferences/about",
    "http://127.0.0.1:5173/#/preview/a/../b",
  ])
    assert.equal(previewOfLink(other), undefined);
});
