import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { search, searchEntries } from "./search.ts";

const entries = searchEntries([
  { id: "p1", name: "Temp", folders: ["/tmp/x"] } as never,
]);

test("every declared setting and page can be found by its title, and a hidden one cannot", () => {
  for (const setting of SETTINGS as readonly SettingDefinition[]) {
    if (setting.hidden === true) {
      assert.ok(
        !entries.some((entry) => entry.id === `setting.${setting.key}`),
        setting.title,
      );
      continue;
    }
    const found = search(entries, setting.title);
    assert.ok(
      found.some((entry) => entry.id === `setting.${setting.key}`),
      setting.title,
    );
  }
  assert.equal(search(entries, "skills")[0]?.tab, "skills");
});

test("words a title does not say find it too, and projects have pages", () => {
  assert.ok(
    search(entries, "dark").some((entry) => entry.tab === "appearance"),
  );
  assert.ok(
    search(entries, "compaction").some(
      (entry) => entry.tab === "conversations",
    ),
  );
  assert.ok(
    search(entries, "shortcuts").some((entry) => entry.tab === "keyboard"),
  );
  assert.ok(
    search(entries, "skill folders").some(
      (entry) => entry.id === "x.skill-folders",
    ),
  );
  // What a page holds, said nowhere in the nav.
  for (const [query, tab] of [
    ["scenes", "appearance"],
    ["traits", "personalization"],
    ["accounts", "providers"],
    ["sleep", "studios"],
    ["updates", "about"],
  ])
    assert.ok(
      search(entries, query ?? "").some((entry) => entry.id === `page.${tab}`),
      query,
    );
  assert.equal(search(entries, "temp")[0]?.project, "p1");
  assert.deepEqual(search(entries, "   "), []);
  assert.deepEqual(search(entries, "zzqqxx"), []);
});
