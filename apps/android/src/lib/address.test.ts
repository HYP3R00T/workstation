import assert from "node:assert/strict";
import { test } from "vitest";
import { originOf } from "./address";

test("an address is taken as people write it", () => {
  for (const typed of [
    "desk.example.ts.net",
    " https://Desk.example.ts.net/ ",
    "desk.example.ts.net:443",
  ])
    assert.equal(originOf(typed), "https://desk.example.ts.net", typed);
  assert.equal(
    originOf("desk.example.ts.net:8443"),
    "https://desk.example.ts.net:8443",
  );
});

test("without encryption only this device is reached", () => {
  assert.equal(originOf("http://localhost:7431"), "http://localhost:7431");
  assert.equal(originOf("http://desk.example.ts.net"), undefined);
});

test("what is no address is refused", () => {
  for (const typed of [
    "",
    "desk",
    "my desk.example",
    "https://desk.example/path",
    "javascript:alert(1)",
    "user@desk.example",
    "desk..example",
    "desk.example:99999",
  ])
    assert.equal(originOf(typed), undefined, typed);
});
