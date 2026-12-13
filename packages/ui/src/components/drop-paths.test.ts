import assert from "node:assert/strict";
import { test } from "node:test";
import { pathsFromDrop } from "./drop-paths.ts";

const drop = (uri: string, plain = "") => ({
  getData: (type: string) => (type === "text/uri-list" ? uri : plain),
});

test("file links and absolute paths are folders, once each", () => {
  assert.deepEqual(
    pathsFromDrop(
      drop("file:///home/me/my%20app\n# note\n", "/home/me/my app\n/srv/x"),
    ),
    ["/home/me/my app", "/srv/x"],
  );
  assert.deepEqual(pathsFromDrop(drop("", "C:\\work\\site")), [
    "C:\\work\\site",
  ]);
});

test("anything else carries no path", () => {
  assert.deepEqual(pathsFromDrop(drop("", "hello world")), []);
  assert.deepEqual(pathsFromDrop(drop("https://example.com/a")), []);
});
