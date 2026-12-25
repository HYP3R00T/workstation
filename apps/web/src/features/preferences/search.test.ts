import assert from "node:assert/strict";
import {
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { test } from "vitest";
import { search, searchEntries } from "./search.ts";

const projects = [{ id: "p1", name: "Temp", folders: ["/tmp/x"] } as never];
const entries = searchEntries(projects, "pi");

test("every declared setting and page can be found by its title, and one that is not shown cannot", () => {
  for (const setting of SETTINGS as readonly SettingDefinition[]) {
    if (setting.hidden === true || setting.runsOn === "claude-code") {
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
    ["tone", "coordinator"],
    ["memory", "conversations"],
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

test("on Claude Code only what counts there is found", () => {
  const there = searchEntries(projects, "claude-code");
  const has = (id: string) => there.some((entry) => entry.id === id);
  for (const setting of SETTINGS as readonly SettingDefinition[])
    if (setting.runsOn === "pi")
      assert.ok(!has(`setting.${setting.key}`), setting.title);
  for (const id of ["page.providers", "page.mcp", "x.models", "x.code-mode"])
    assert.ok(!has(id), id);
  for (const id of [
    "setting.claudeCode.contextLimit",
    "setting.agent.autoCompaction",
    "setting.agent.maxTurns",
    "setting.claudeCode.model",
    "setting.models.defaultThinking",
    "setting.models.background",
    "setting.models.summaries",
    "setting.agent.retries",
    "setting.agent.compactionKeepRecent",
    "page.tools",
  ])
    assert.ok(has(id), id);
  assert.deepEqual(search(there, "code mode sandbox"), []);
  // The page a result opens is one that is there.
  assert.equal(search(there, "background model")[0]?.tab, "about");
  assert.equal(search(entries, "background model")[0]?.tab, "providers");
});
