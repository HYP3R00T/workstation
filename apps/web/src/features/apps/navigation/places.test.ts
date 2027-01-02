import assert from "node:assert/strict";
import { test } from "vitest";
import { hashOf, type Place, placeOf } from "./places.ts";

test("every place survives the trip to an address and back", () => {
  const places: Place[] = [
    { kind: "area", area: "home" },
    { kind: "area", area: "artifacts" },
    { kind: "area", area: "inbox" },
    { kind: "area", area: "activity" },
    { kind: "preferences", tab: "keyboard" },
    { kind: "preferences", tab: "appearance", project: "a b/c" },
    { kind: "studios" },
    {
      kind: "studios",
      view: {
        studio: "video",
        screen: "cut",
        params: { take: "3", note: "a&b" },
      },
    },
    { kind: "project", projectId: "p1", tab: "board" },
    { kind: "conversation", id: 42 },
    { kind: "athena" },
    { kind: "new" },
    { kind: "new", sectionId: "s1" },
  ];
  for (const place of places) assert.deepEqual(placeOf(hashOf(place)), place);
});

test("a link to a page that became part of another lands there", () => {
  assert.deepEqual(placeOf("#/usage"), { kind: "area", area: "activity" });
  for (const [old, tab] of [
    ["application", "behaviour"],
    ["notifications", "behaviour"],
    ["advanced", "system"],
    ["runson", "providers"],
    ["sound", "providers"],
    ["prompts", "conversations"],
    ["computers", "tools"],
    ["widgets", "studios"],
    ["personalization", "coordinator"],
    ["memory", "conversations"],
  ])
    assert.deepEqual(placeOf(`#/preferences/${old}`), {
      kind: "preferences",
      tab,
    });
});

test("an address that names no place gives nothing", () => {
  for (const hash of [
    "",
    "#",
    "#/nowhere",
    "#/machines",
    "#/c/abc",
    "#/preferences/nope",
  ])
    assert.equal(placeOf(hash), undefined);
});
