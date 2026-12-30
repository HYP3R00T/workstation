import assert from "node:assert/strict";
import type { SkillCatalog } from "@workstation/protocol";
import { test } from "vitest";
import { newSkillsText, sharedSkills } from "./new-skills.ts";

test("only the folders that programs share count, and only what agents see is told", () => {
  const root = (path: string, label: string, scope = "user") => ({
    ...{ path, label, scope },
  });
  const skill = (name: string, at: string, more = {}) => ({
    ...{ name, root: at, enabled: true, status: "ok" },
    ...more,
  });
  const catalog = {
    roots: [
      root("/own", "Workstation"),
      root("/agents", "Agents"),
      root("/claude", "Claude Code"),
      root("/project", "Agents", "project"),
    ],
    skills: [
      skill("mine", "/own"),
      skill("chart", "/agents"),
      skill("chart", "/claude", { status: "shadowed" }),
      skill("off", "/claude", { enabled: false }),
      skill("here", "/project"),
    ],
  } as unknown as SkillCatalog;
  assert.deepEqual(sharedSkills(catalog), {
    all: ["chart", "off"],
    seen: ["chart"],
  });
});

test("says one, a few or many by name", () => {
  const text = (...names: string[]) => newSkillsText(names).text;
  assert.match(text("a"), /^a was added .* it now\.$/);
  assert.match(text("a", "b"), /^a and b were added/);
  assert.match(text("a", "b", "c"), /^a, b and c were added/);
  assert.match(text("a", "b", "c", "d", "e"), /^a, b, c and 2 more were added/);
  assert.equal(newSkillsText(["a", "b"]).title, "2 new skills");
});
