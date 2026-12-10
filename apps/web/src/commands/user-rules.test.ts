import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveRules, type KeyRule, resolveKey } from "./bindings.ts";
import {
  isCustomized,
  rebind,
  removeBinding,
  resetCommand,
} from "./user-rules.ts";

const defaults: KeyRule[] = [{ key: "Mod+B", command: "view.toggleSidebar" }];
const active = (user: KeyRule[]) =>
  effectiveRules(
    [
      { layer: "default", rules: defaults },
      { layer: "user", rules: user },
    ],
    "other",
  );

test("rebinding a default removes the old key and adds the new one", () => {
  const old = active([])[0];
  const user = rebind([], "view.toggleSidebar", old, "Mod+Alt+S");
  assert.deepEqual(user, [
    { key: "Mod+B", command: "-view.toggleSidebar" },
    { key: "Mod+Alt+S", command: "view.toggleSidebar" },
  ]);
  const rules = active(user);
  assert.equal(resolveKey("Mod+B", rules, {}), undefined);
  assert.equal(
    resolveKey("Mod+Alt+S", rules, {})?.command,
    "view.toggleSidebar",
  );
  assert.equal(isCustomized(user, "view.toggleSidebar"), true);
});

test("rebinding the user's own key replaces it in place", () => {
  const first = rebind([], "x.run", undefined, "Mod+1");
  const mine = active(first).find((rule) => rule.command === "x.run");
  assert.deepEqual(rebind(first, "x.run", mine, "Mod+2"), [
    { key: "Mod+2", command: "x.run" },
  ]);
});

test("removing and resetting", () => {
  const removed = removeBinding([], active([])[0] as never);
  assert.deepEqual(removed, [{ key: "Mod+B", command: "-view.toggleSidebar" }]);
  assert.deepEqual(resetCommand(removed, "view.toggleSidebar"), []);
  assert.equal(isCustomized([], "view.toggleSidebar"), false);
});
