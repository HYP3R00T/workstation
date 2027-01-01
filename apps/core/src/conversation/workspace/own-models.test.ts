// What a workspace from before each conversation chose its own program is made into: nothing changes program.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { PreferencesStore } from "../../base/preferences/store.ts";
import { ownModels } from "./own-models.ts";
import { fromStored, type WorkspaceState } from "./workspace.ts";

const claude = (modelId: string) => ({ provider: "claude-code", modelId });
const openai = { provider: "openai", modelId: "gpt-6" };
const anthropic = { provider: "anthropic", modelId: "claude-opus-5-6" };
const builtin = { provider: "echo", modelId: "echo" };
const models = { getModel: (provider: string) => ({ provider }) } as never;

/** A workspace and its settings as the version before kept them. */
async function before(
  shared: Record<string, unknown>,
  local: Record<string, unknown>,
) {
  const folder = await mkdtemp(join(tmpdir(), "ws-own-models-"));
  const paths = [join(folder, "shared.json"), join(folder, "local.json")];
  for (const [at, values] of [shared, local].entries())
    writeFileSync(paths[at] as string, JSON.stringify({ values }));
  const open = () => PreferencesStore.open(paths[0] as string, paths[1]);
  const conversation = (id: number, model?: object) => ({
    id,
    title: "One",
    titled: true,
    createdAt: 1,
    updatedAt: 1,
    ...(model && { model }),
  });
  const project = (id: string, model?: object) => ({
    id,
    name: id,
    folders: [],
    ...(model && { model }),
  });
  const state = fromStored({
    coordinator: 1,
    projects: [project("none"), project("paid", openai)],
    sections: [],
    conversations: [
      conversation(1),
      conversation(2, openai),
      conversation(3, anthropic),
      conversation(4, claude("claude-fable-5-2")),
    ],
    model: openai,
    thinkingLevel: "low",
  } as never);
  return { state, open };
}
const chosen = (state: WorkspaceState) => [
  ...state.conversations.map(({ model }) => model),
  ...state.projects.map(({ model }) => model),
];

test("where all ran on Claude Code, all goes on there, and its model is the one default", async () => {
  const { state, open } = await before(
    {
      "claudeCode.model": "claude-haiku-5-5",
      "models.defaultModel": "openai/gpt-6",
      "models.helpers": "openai/gpt-6",
      "models.summaries": "openai/gpt-6",
      "learning.model": "claude-code/claude-haiku-5-5",
      "models.background": "off",
    },
    { "agents.runsOn": "claude-code" },
  );
  const preferences = await open();
  const now = await ownModels(state, preferences, models, builtin);
  const usual = claude("claude-haiku-5-5");
  assert.deepEqual(chosen(now), [
    usual,
    usual,
    claude("claude-opus-5-6"),
    claude("claude-fable-5-2"),
    undefined,
    usual,
  ]);
  const value = (key: string) => preferences.value(key);
  assert.equal(value("models.defaultModel"), "claude-code/claude-haiku-5-5");
  assert.equal(value("models.helpers"), "");
  assert.equal(value("models.summaries"), "openai/gpt-6");
  assert.equal(value("learning.model"), "claude-code/claude-haiku-5-5");
  assert.equal(value("models.background"), "off");

  // Once: what the owner chooses afterwards stays, also after a restart, when the old settings are still in the files.
  const again = await open();
  assert.equal(again.leftOver("agents.runsOn"), "claude-code");
  await again.patch({
    revision: again.get().revision,
    set: { "models.defaultModel": "openai/gpt-6" },
  });
  const later = { ...now, conversations: state.conversations };
  assert.equal(await ownModels(later, again, models, builtin), later);
  assert.equal(again.value("models.defaultModel"), "openai/gpt-6");
});

test("where all ran on pi, what was Claude Code's goes on with the default, and the defaults stay", async () => {
  const { state, open } = await before(
    {
      "models.defaultModel": "anthropic/claude-opus-5-6",
      "models.helpers": "claude-code/claude-haiku-5-5",
      "models.background": "openai/gpt-6",
    },
    {},
  );
  const preferences = await open();
  const now = await ownModels(state, preferences, models, builtin);
  assert.deepEqual(chosen(now), [
    anthropic,
    openai,
    anthropic,
    anthropic,
    undefined,
    openai,
  ]);
  assert.equal(
    preferences.value("models.defaultModel"),
    "anthropic/claude-opus-5-6",
  );
  assert.equal(preferences.value("models.helpers"), "");
  assert.equal(preferences.value("models.background"), "openai/gpt-6");
});
