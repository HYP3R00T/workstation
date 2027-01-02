import assert from "node:assert/strict";
import { test } from "vitest";
import { leadsOut, readable, studioPath } from "./frame-paths.ts";

test("a studio's frame reaches its own routes and nothing beside them", () => {
  assert.equal(
    studioPath("video", "/library?all=1"),
    "/api/studios/video/api/library?all=1",
  );
  assert.equal(studioPath("video", "a/../b"), "/api/studios/video/api/b");
  for (const path of [
    "../enabled",
    "/../../other/api/x",
    "/%2e%2e/%2E%2e/hooks",
    "/..\\..\\..\\preferences",
    "\t../../../preferences",
    "/a/../../../../login-links",
  ])
    assert.throws(() => studioPath("video", path), /not one of/, path);
});

test("a studio's frame reads what is listed", () => {
  assert.equal(
    readable("/api/git/activity?days=7"),
    "/api/git/activity?days=7",
  );
  assert.equal(readable("/api/projects/x/github"), "/api/projects/x/github");
  for (const path of [
    "/api/conversations/1/messages",
    "/api/secrets",
    "/api/work",
    "/api/work/answers?q=x",
    "/api/usage/../secrets",
    "//evil.example/api/usage",
    "https://evil.example/api/usage",
  ])
    assert.throws(() => readable(path), /cannot read/, path);
});

test("a widget's link leads only to a whole address from its data", () => {
  const known = [JSON.stringify({ url: "https://github.com/a/b/pull/3" })];
  assert.equal(leadsOut("https://github.com/a/b/pull/3", known), true);
  for (const address of [
    "https://github.com/a/b/pull/3?said=secret",
    "https://github.com/a/b/pull/",
    "https://evil.example/",
    "javascript:alert(1)",
  ])
    assert.equal(leadsOut(address, known), false, address);
});
