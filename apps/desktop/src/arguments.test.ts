import assert from "node:assert/strict";
import { test } from "node:test";
import { pageAt, placeFrom, placeOf } from "./arguments.ts";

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
