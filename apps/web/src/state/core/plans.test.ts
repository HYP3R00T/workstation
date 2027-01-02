import assert from "node:assert/strict";
import { test } from "vitest";
import { plansByProvider } from "./plans.ts";

const usage = (provider: string, name: string) => ({
  ...{ provider, name },
  windows: [],
});

test("every account's plan stands under its provider, by the name its owner gave it", () => {
  const groups = plansByProvider(
    [
      usage("claude-code", "Claude Code"),
      usage("shop~2", "Work"),
      usage("shop", "Shop"),
    ],
    [
      { id: "", inUse: false, usage: usage("claude-code#", "Account 1") },
      { id: "2", inUse: true, usage: usage("claude-code", "Client A") },
    ],
  );
  assert.deepEqual(
    groups.map(({ name, accounts }) => [name, ...accounts.map((a) => a.name)]),
    [
      ["Claude Code", "Account 1", "Client A"],
      ["Shop", "Account 1", "Work"],
    ],
  );
});
