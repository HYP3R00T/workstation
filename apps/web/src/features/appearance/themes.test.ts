import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILTIN_THEMES } from "@workstation/protocol/themes";
import { customId, duplicate, importThemes } from "./themes.ts";

test("custom IDs come from the name and never repeat", () => {
  const first = duplicate(BUILTIN_THEMES[0] as never, BUILTIN_THEMES);
  assert.equal(first.id, "custom-workstation-light-copy");
  assert.equal(first.name, "Workstation Light copy");
  assert.equal(
    customId("Workstation Light copy", [...BUILTIN_THEMES, first]),
    "custom-workstation-light-copy-2",
  );
  assert.equal(customId("!!!", []), "custom-theme");
});

test("importing takes one theme or a list and names what is wrong", () => {
  const nord = BUILTIN_THEMES.find((theme) => theme.id === "nord");
  const one = importThemes(JSON.stringify(nord), BUILTIN_THEMES);
  assert.ok(Array.isArray(one));
  assert.equal(one[0]?.id, "custom-nord");
  const two = importThemes(JSON.stringify([nord, nord]), BUILTIN_THEMES);
  assert.ok(Array.isArray(two));
  assert.deepEqual(
    two.map((theme) => theme.id),
    ["custom-nord", "custom-nord-2"],
  );
  assert.equal(importThemes("{", []), "That is not JSON.");
  assert.match(
    String(importThemes(JSON.stringify({ ...nord, mode: "dim" }), [])),
    /mode/,
  );
});
