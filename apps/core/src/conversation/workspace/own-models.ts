// Once, for a workspace from before each conversation chose its own program: there was one setting for all, and what a
// conversation was set to was read for the program in use. Here every conversation and project is given the model it
// really ran on, so none of them changes program, and the two defaults become one.
import type { ModelRef } from "@workstation/protocol";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import { CLAUDE_CODE, MODELS } from "../../models/claude-code/models.ts";
import { namesClaude, onClaude } from "../../models/claude-code/runs-on.ts";
import type { Models } from "../../models/engine/ai.ts";
import type { WorkspaceState } from "./workspace.ts";

/** Settings that name a model, and named none where it was the other program's. */
const PER_PROGRAM = ["models.helpers", "models.background", "learning.model"];

export async function ownModels(
  state: WorkspaceState,
  preferences: PreferencesStore,
  models: Pick<Models, "getModel">,
  builtin: ModelRef,
): Promise<WorkspaceState> {
  if (state.ownModels === true) return state;
  const claude = preferences.leftOver("agents.runsOn") === CLAUDE_CODE;
  const usual = claude
    ? claudeDefault(preferences.leftOver("claudeCode.model"))
    : (named(preferences.value("models.defaultModel"), models) ??
      state.model ??
      builtin);
  const ran = (ref: ModelRef | undefined): ModelRef => {
    if (ref === undefined) return usual;
    if (onClaude(ref) === claude) return ref;
    // The same model, had from Claude Code.
    return claude && MODELS.includes(ref.modelId)
      ? { provider: CLAUDE_CODE, modelId: ref.modelId }
      : usual;
  };
  // First, so that a Core that ends in between does all of it again.
  const set: Record<string, unknown> = claude
    ? { "models.defaultModel": `${CLAUDE_CODE}/${usual.modelId}` }
    : {};
  for (const key of PER_PROGRAM) {
    const value = String(preferences.value(key) ?? "");
    if (value.includes("/") && namesClaude(value) !== claude) set[key] = null;
  }
  if (Object.keys(set).length > 0)
    await preferences.patch({ revision: preferences.get().revision, set });
  return {
    ...state,
    ownModels: true,
    conversations: state.conversations.map((item) => ({
      ...item,
      model: ran(item.model),
    })),
    projects: state.projects.map((item) =>
      item.model === undefined ? item : { ...item, model: ran(item.model) },
    ),
  };
}

const claudeDefault = (chosen: unknown): ModelRef => ({
  provider: CLAUDE_CODE,
  modelId:
    MODELS.find((id) => id === chosen) ?? (MODELS[0] as (typeof MODELS)[0]),
});

function named(
  setting: unknown,
  models: Pick<Models, "getModel">,
): ModelRef | undefined {
  const ref = String(setting ?? "").trim();
  const slash = ref.indexOf("/");
  if (slash < 1) return undefined;
  const model = {
    provider: ref.slice(0, slash),
    modelId: ref.slice(slash + 1),
  };
  return models.getModel(model.provider, model.modelId) && model;
}
