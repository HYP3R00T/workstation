import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinModels } from "./ai-providers.ts";
import { isFreeModel } from "./free-models.ts";

test("free means zero price on a provider where that means free use", () => {
  const zero = { cost: { input: 0, output: 0 } };
  assert.equal(isFreeModel("openrouter", zero), true);
  assert.equal(isFreeModel("qwen-token-plan", zero), false);
  assert.equal(
    isFreeModel("openrouter", { cost: { input: 1, output: 0 } }),
    false,
  );
});

test("Pi's catalog has free models from the listed providers and none from plan providers", () => {
  const models = builtinModels({} as never);
  const free = new Set<string>();
  for (const provider of models.getProviders()) {
    if (provider.getModels().some((m) => isFreeModel(provider.id, m))) {
      free.add(provider.id);
    }
  }
  assert.ok(free.has("openrouter"));
  assert.ok(![...free].some((id) => id.includes("token-plan")));
});
