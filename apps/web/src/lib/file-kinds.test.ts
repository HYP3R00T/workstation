import assert from "node:assert/strict";
import { test } from "node:test";
import { kindOf, looksLikeFile, pathOfLink } from "./file-kinds.ts";

test("kinds follow the extension", () => {
  assert.equal(kindOf("morning-brief.html"), "html");
  assert.equal(kindOf("a/b/brief.PNG"), "image");
  assert.equal(kindOf("README.md"), "markdown");
  assert.equal(kindOf("src/main.ts"), "code");
  assert.equal(kindOf("notes.txt"), "text");
  assert.equal(kindOf("archive.zip"), undefined);
  assert.equal(kindOf("Makefile"), undefined);
});

test("only plain paths count as mentions of a file", () => {
  assert.equal(looksLikeFile("brief.png"), true);
  assert.equal(looksLikeFile("out/brief.html"), true);
  assert.equal(looksLikeFile("./out/brief.html"), true);
  assert.equal(looksLikeFile("https://example.com/a.png"), false);
  assert.equal(looksLikeFile("mailto:a@b.c"), false);
  assert.equal(looksLikeFile("#top"), false);
  assert.equal(looksLikeFile("../secret.md"), false);
  assert.equal(looksLikeFile("two words.md"), false);
  assert.equal(looksLikeFile("zip.zip"), false);
});

test("a link loses its query, anchor and leading dot-slash", () => {
  assert.equal(pathOfLink("./out/a.html#top"), "out/a.html");
  assert.equal(pathOfLink("my%20file.md"), "my file.md");
});
