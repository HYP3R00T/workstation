import assert from "node:assert/strict";
import { test } from "node:test";
import { isOutside, mayLoad } from "./reach.ts";

const CORE = "http://127.0.0.1:7431";
const OWN =
  "file:///home/me/.workstation/app/desktop/versions/1/resources/app/";

test("a page loads from its own Workstation and from itself", () => {
  for (const url of [
    `${CORE}/api/workspace`,
    "ws://127.0.0.1:7431/api/terminal",
    "data:image/png;base64,AA==",
    `blob:${CORE}/0d1f`,
    `${OWN}screen.html`,
  ])
    assert.equal(mayLoad(url, CORE, OWN), true, url);
});

test("and from nowhere else, another port of this computer included", () => {
  for (const url of [
    "http://127.0.0.1:7432/",
    "http://localhost:7431/",
    "https://127.0.0.1:7431/",
    "http://127.0.0.1:7431@evil.example/",
    "ws://127.0.0.1:9229/json",
    "https://example.com/pixel.png",
    "blob:http://127.0.0.1:8080/0d1f",
    "file:///etc/passwd",
    `${OWN}../../../../../../core/token`,
    `${OWN}%2e%2e/%2e%2e/part.json`,
    "chrome://gpu",
    "not an address",
  ])
    assert.equal(mayLoad(url, CORE, OWN), false, url);
});

test("a preview's page is in a frame with an address of its own", () => {
  const around = "http://p0123456789ab.localhost:7431";
  const frame = "http://page.p0123456789ab.localhost:7431";
  assert.equal(mayLoad(`${frame}/api/workspace`, around, OWN, frame), true);
  assert.equal(mayLoad(`${frame}/api/workspace`, around, OWN), false);
  assert.equal(mayLoad(`${CORE}/api/workspace`, around, OWN, frame), false);
});

test("before Workstation is found only the first screen loads", () => {
  assert.equal(mayLoad(`${OWN}screen.css`, undefined, OWN), true);
  assert.equal(mayLoad(`${CORE}/`, undefined, OWN), false);
});

test("the owner's browser gets web and mail links alone", () => {
  assert.equal(isOutside("https://example.com/"), true);
  assert.equal(isOutside("mailto:someone@example.com"), true);
  for (const url of ["file:///etc/passwd", "javascript:1", "ssh://x", "x"])
    assert.equal(isOutside(url), false, url);
});
