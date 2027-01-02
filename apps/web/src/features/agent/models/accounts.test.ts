import assert from "node:assert/strict";
import { test } from "vitest";
import { choosable } from "./accounts.ts";
import { type Choice, grouped } from "./ModelPicker.tsx";

const one = (id: string, signedIn = true) => ({ id, name: id, signedIn });

test("a conversation's own account answers while it is signed in, otherwise the one in use", () => {
  const both = [one(""), one("2")];
  assert.equal(choosable(both, "2", "").chosen, "2");
  assert.equal(choosable(both, "", "2").chosen, "");
  assert.equal(choosable(both, undefined, "2").chosen, "2");
  // Removed, or signed out of.
  assert.equal(choosable(both, "3", "").chosen, "");
  const out = choosable([one(""), one("2", false)], "2", "");
  assert.equal(out.chosen, "");
  assert.deepEqual(out.accounts, [one("")]);
});

test("the accounts of a provider are one group, each model in it once, and other providers stay apart", () => {
  const choice = (provider: string, modelId: string): Choice => ({
    ...{ provider, modelId, providerName: provider, name: modelId },
    label: modelId,
  });
  const groups = grouped(
    [
      choice("shop~2", "large"),
      choice("shop", "small"),
      choice("shop-api", "small"),
      choice("shop~2", "small"),
    ],
    [
      { id: "shop", name: "Shop" },
      { id: "shop~2", name: "Work" },
    ],
  );
  assert.deepEqual(
    groups.map(({ id, provider, choices }) => [
      id,
      provider,
      ...choices.map((item) => `${item.provider}/${item.modelId}`),
    ]),
    [
      ["shop", "Shop", "shop~2/large", "shop/small"],
      ["shop-api", "shop-api", "shop-api/small"],
    ],
  );
});
