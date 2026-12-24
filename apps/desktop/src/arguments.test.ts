import assert from "node:assert/strict";
import { test } from "node:test";
import { frameOf, pageAt, placeFrom, placeOf, previewIn } from "./arguments.ts";

test("takes what the command passes on", () => {
  assert.deepEqual(placeFrom([]), {});
  assert.deepEqual(
    placeFrom(["--open", "--route=/c/12", "--address=http://127.0.0.1:7441/x"]),
    { route: "/c/12", address: "http://127.0.0.1:7441" },
  );
});

test("starts with nothing else, Chromium's switches among it", () => {
  for (const arg of [
    "--remote-debugging-port=9222",
    "--remote-debugging-pipe",
    "--inspect",
    "--no-sandbox",
    "--user-data-dir=/tmp/x",
    "--load-extension=/tmp/x",
    "/tmp/app.js",
    "--route=//evil.example",
    "--route=https://evil.example",
    "--address=https://evil.example",
    "--address=http://127.0.0.1.evil.example",
    "--address=http://x@127.0.0.1",
    "--address=http://localhost.evil.example",
    "--entry=/login?code=x",
    "--address=file:///etc",
  ])
    assert.throws(() => placeFrom(["--open", arg]), /does not take/, arg);
});

test("reads what a second start says with the same care", () => {
  assert.deepEqual(placeOf({ route: "/home" }), { route: "/home" });
  for (const said of [undefined, null, 1, { route: "//x" }, { address: "x" }])
    assert.deepEqual(placeOf(said), {});
});

test("a route is a place after the # and never a path of Core's", () => {
  assert.equal(
    pageAt("http://127.0.0.1:7431", "/login?code=x"),
    "http://127.0.0.1:7431/#/login?code=x",
  );
});

test("a preview is known by its name, and only a changed page has a frame", () => {
  const page = "http://p0123456789ab.localhost:7431";
  assert.deepEqual(previewIn(`${page}/?code=x`), {
    address: page,
    entry: "/?code=x",
  });
  assert.equal(frameOf(page), "http://page.p0123456789ab.localhost:7431");
  const copy = "http://preview.localhost:7531";
  assert.deepEqual(previewIn(`${copy}/login?code=x`), {
    address: copy,
    entry: "/login?code=x",
  });
  assert.equal(frameOf(copy), undefined);
  for (const url of [
    "http://127.0.0.1:7431/",
    "http://page.p0123456789ab.localhost:7431/",
    "https://preview.localhost/",
    "http://preview.localhost.evil.example/",
  ])
    assert.equal(previewIn(url), undefined, url);
  assert.equal("entry" in placeOf({ entry: "/x" }), false);
});
