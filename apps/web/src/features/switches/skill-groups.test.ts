import assert from "node:assert/strict";
import { test } from "node:test";
import { groupSkills, tally } from "./skill-groups.ts";

const skill = (name: string, group: "claude" | "agnostic" | "project") => ({
  name,
  group,
  status: "ok",
  modelInvocable: true,
  enabled: true,
});

test("groups come out in listing order and empty ones are left out", () => {
  const groups = groupSkills([
    skill("a", "claude"),
    skill("b", "project"),
    skill("c", "claude"),
  ]);
  assert.deepEqual(
    groups.map((group) => [group.id, group.skills.length]),
    [
      ["project", 1],
      ["claude", 2],
    ],
  );
});

test("the tally counts only skills a switch can change", () => {
  assert.deepEqual(
    tally([
      skill("a", "claude"),
      { ...skill("b", "claude"), enabled: false },
      { ...skill("c", "claude"), status: "shadowed" },
      { ...skill("d", "claude"), modelInvocable: false },
    ]),
    { on: 1, of: 2 },
  );
});
