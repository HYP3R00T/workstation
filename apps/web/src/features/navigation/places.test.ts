import assert from "node:assert/strict";
import { test } from "node:test";
import { hashOf, type Place, placeOf } from "./places.ts";

test("every place survives the trip to an address and back", () => {
  const places: Place[] = [
    { kind: "area", area: "home" },
    { kind: "area", area: "inbox" },
    { kind: "area", area: "usage" },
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
    { kind: "preview", id: "p4e867efdbd81" },
    { kind: "new" },
    { kind: "new", sectionId: "s1" },
  ];
  for (const place of places) assert.deepEqual(placeOf(hashOf(place)), place);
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
