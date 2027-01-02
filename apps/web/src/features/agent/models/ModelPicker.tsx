// The models to choose from: only those the owner added under Agents & Providers, in their order, plus the built-in
// stub, as Console does: connecting a provider adds none of its models here.
import { baseProvider, type ProviderState } from "@workstation/protocol";

export type Choice = {
  provider: string;
  modelId: string;
  /** The provider's name, the heading of its models' group. */
  providerName: string;
  /** The model's own name, or the provider's for the built-in one. */
  name: string;
  /** Both, for flat lists: "OpenAI › gpt-6-luna". */
  label: string;
};

/**
 * The picker's models: the owner's list, in its order, from connected providers, and all of each other program installed
 * here, such as Claude Code.
 */
export function pickerChoices(
  state: ProviderState,
  enabled: readonly string[],
): Choice[] {
  const byId = new Map(
    state.providers.map((provider) => [provider.id, provider]),
  );
  const refs = [...new Set([...(state.ofPrograms ?? []), ...enabled])];
  const choices: Choice[] = [];
  for (const ref of refs) {
    const slash = ref.indexOf("/");
    const provider = byId.get(ref.slice(0, slash));
    if (slash < 0 || provider === undefined) continue;
    if (provider.program === undefined && provider.connected === undefined)
      continue;
    choices.push({
      provider: provider.id,
      modelId: ref.slice(slash + 1),
      providerName: provider.name,
      name: ref.slice(slash + 1),
      label: `${provider.name} › ${ref.slice(slash + 1)}`,
    });
  }
  // The model in use stays listed even when it is not turned on, so the picker always shows what answers.
  const inUse = `${state.model.provider}/${state.model.modelId}`;
  const listed = (ref: string) =>
    choices.some((choice) => `${choice.provider}/${choice.modelId}` === ref);
  if (
    !listed(inUse) &&
    inUse !== `${state.defaultModel.provider}/${state.defaultModel.modelId}`
  ) {
    const provider = byId.get(state.model.provider);
    const providerName = provider?.name ?? state.model.provider;
    choices.push({
      ...state.model,
      providerName,
      name: state.model.modelId,
      label: `${providerName} › ${state.model.modelId}`,
    });
  }
  // The built-in stub is offered only while it is what answers, so a fresh install still shows its model.
  if (
    inUse === `${state.defaultModel.provider}/${state.defaultModel.modelId}`
  ) {
    const builtin = byId.get(state.defaultModel.provider);
    const builtinName = builtin?.name ?? state.defaultModel.provider;
    choices.push({
      ...state.defaultModel,
      providerName: builtinName,
      name: builtinName,
      label: builtinName,
    });
  }
  return choices;
}

/**
 * Choices under their provider, in the owner's order. A provider's accounts are one: a model picked for several of them is
 * listed once, for the first.
 */
export function grouped(
  choices: readonly Choice[],
  providers: readonly { id: string; name: string }[],
): { id: string; provider: string; choices: Choice[] }[] {
  const groups: { id: string; provider: string; choices: Choice[] }[] = [];
  for (const choice of choices) {
    const id = baseProvider(choice.provider);
    let group = groups.find((item) => item.id === id);
    if (group === undefined) {
      const { name = choice.providerName } =
        providers.find((item) => item.id === id) ?? {};
      group = { id, provider: name, choices: [] };
      groups.push(group);
    }
    if (!group.choices.some(({ modelId }) => modelId === choice.modelId))
      group.choices.push(choice);
  }
  return groups;
}
