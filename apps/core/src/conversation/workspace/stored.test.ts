// What was stored under an older name is read under the one it has now.
import assert from "node:assert/strict";
import { test } from "vitest";
import { fromStored } from "./workspace.ts";

test("a proposal for a persona, stored before they were called agents, is one for an agent", () => {
  const kinds = (proposals: object[]) =>
    fromStored({ proposals } as never).proposals?.map(({ edit }) => edit?.kind);
  assert.deepEqual(
    kinds([
      { id: "a", edit: { kind: "persona", name: "ledger" } },
      { id: "b", edit: { kind: "skill", name: "bills" } },
      { id: "c" },
    ]),
    ["agent", "skill", undefined],
  );
});
