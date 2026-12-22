// The model picker (`models.enabled`) holds only models of connected providers: Core drops the rest when it starts
// and whenever a provider is disconnected.
import type { ProviderState } from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";
import type { PreferencesStore } from "../preferences/store.ts";
import type { ProviderHost } from "./host.ts";

/** The refs ("provider/model") whose provider is connected, in their order. */
export function connectedOnly(
  enabled: readonly unknown[],
  connected: ReadonlySet<string>,
): string[] {
  return enabled.filter(
    (ref): ref is string =>
      typeof ref === "string" &&
      ref.includes("/") &&
      connected.has(ref.slice(0, ref.indexOf("/"))),
  );
}

/** Drops picker entries whose provider is not connected. */
export async function prunePicker(
  preferences: PreferencesStore,
  providers: ProviderHost,
): Promise<void> {
  const enabled = preferences.value("models.enabled");
  if (!Array.isArray(enabled)) return;
  const connected = new Set(
    (await providers.state()).providers
      .filter((provider) => provider.connected !== undefined)
      .map((provider) => provider.id),
  );
  const kept = connectedOnly(enabled, connected);
  if (kept.length === enabled.length) return;
  await preferences.patch({
    revision: preferences.get().revision,
    set: { "models.enabled": kept },
  });
}

/**
 * A provider's everyday models, for its first sign-in, so the picker is not empty: the newest version of each family
 * (Claude Fable, Opus, Sonnet, Haiku; GPT Astra, Sol, Terra, Luna). Only Anthropic and OpenAI for now; any other
 * provider's models are picked in Preferences › Models & providers.
 */
const CLAUDE = ["fable", "opus", "sonnet", "haiku"].map(
  (family) => new RegExp(`^claude-${family}-[\\d-]+$`),
);
// OpenAI names the version before the family: gpt-6.2-sol, not gpt-sol-6.2.
const GPT = ["astra", "sol", "terra", "luna"].map(
  (family) => new RegExp(`^gpt-[\\d.]+-${family}$`),
);
const STARTERS: Record<string, readonly RegExp[]> = {
  anthropic: CLAUDE,
  openai: GPT,
  // ChatGPT sign-in.
  "openai-codex": GPT,
};

/** The numbers in an id, for "newest": claude-opus-5-5 is [5, 5]. A dated snapshot's 8-digit date never wins. */
function version(id: string): number[] {
  return (id.match(/\d+/g) ?? []).map(Number).filter((part) => part < 1e7);
}

function newer(a: string, b: string): boolean {
  const left = version(a);
  const right = version(b);
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (left[at] ?? -1) - (right[at] ?? -1);
    if (difference !== 0) return difference > 0;
  }
  return a < b;
}

/** The newest of `ids` in a family. */
function newestOf(family: RegExp, ids: readonly string[]): string | undefined {
  return ids
    .filter((id) => family.test(id))
    .reduce<string | undefined>(
      (best, id) => (best === undefined || newer(id, best) ? id : best),
      undefined,
    );
}

/** The starter models of `provider` among `ids`, as picker refs ("provider/model"), best first. */
export function starterModels(
  provider: string,
  ids: readonly string[],
): string[] {
  return (STARTERS[provider] ?? []).flatMap((family) => {
    const id = newestOf(family, ids);
    return id === undefined ? [] : [`${provider}/${id}`];
  });
}

/**
 * Puts a newly connected provider's starter models at the end of the picker, unless the picker already holds one of
 * its models (a reconnect keeps the owner's own choice).
 */
export async function seedPicker(
  preferences: PreferencesStore,
  providers: ProviderHost,
  provider: string,
): Promise<void> {
  const enabled = preferences.value("models.enabled");
  const list = Array.isArray(enabled)
    ? enabled.filter((ref): ref is string => typeof ref === "string")
    : [];
  if (list.some((ref) => ref.startsWith(`${provider}/`))) return;
  const starters = starterModels(
    provider,
    providers.modelsOf(provider).map((model) => model.id),
  );
  if (starters.length === 0) return;
  await preferences.patch({
    revision: preferences.get().revision,
    set: { "models.enabled": [...list, ...starters] },
  });
}

/**
 * `enabled` with each family's newest version put just before the version the owner already has, unless it was offered
 * before; and what was offered now. Pi's updates bring new models, and this is how they reach the picker: once, so one
 * the owner takes out stays out, and only in families the owner uses.
 */
export function withNewVersions(
  enabled: readonly string[],
  offered: readonly string[],
  provider: string,
  ids: readonly string[],
): { enabled: string[]; offered: string[] } {
  const list = [...enabled];
  const added: string[] = [];
  for (const family of STARTERS[provider] ?? []) {
    const id = newestOf(family, ids);
    if (id === undefined) continue;
    const ref = `${provider}/${id}`;
    if (list.includes(ref) || offered.includes(ref)) continue;
    const at = list.findIndex(
      (item) =>
        item.startsWith(`${provider}/`) &&
        family.test(item.slice(provider.length + 1)) &&
        newer(id, item.slice(provider.length + 1)),
    );
    if (at < 0) continue;
    list.splice(at, 0, ref);
    added.push(ref);
  }
  return { enabled: list, offered: added };
}

/** Puts new versions of the owner's models in the picker, once each: when Core starts, which is after every update. */
export async function offerNewVersions(
  preferences: PreferencesStore,
  providers: ProviderHost,
  log: Logger,
): Promise<void> {
  const strings = (key: string) => {
    const value = preferences.value(key);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  };
  let enabled = strings("models.enabled");
  const before = strings("models.offered");
  const added: string[] = [];
  for (const provider of new Set(enabled.map((ref) => ref.split("/")[0]))) {
    if (provider === undefined || !(provider in STARTERS)) continue;
    // Only what this sign-in may use.
    const models = await providers.models.getAvailable(provider);
    const next = withNewVersions(
      enabled,
      before,
      provider,
      models.map((model) => model.id),
    );
    enabled = next.enabled;
    added.push(...next.offered);
  }
  if (added.length === 0) return;
  await preferences.patch({
    revision: preferences.get().revision,
    set: { "models.enabled": enabled, "models.offered": [...before, ...added] },
  });
  log.info(`new model versions in the picker: ${added.join(", ")}`);
}

/** How new conversations start after a provider's first sign-in: its model, the effort, and for OpenAI short answers. */
export type StartingChoice = {
  modelId: string;
  thinking: string;
  answerLength?: "low";
};

/**
 * The owner's preferred start for a provider (his call, 2026-12-21): OpenAI's newest Terra at low effort with short
 * answers; Anthropic's newest Sonnet at low effort. Undefined for any other provider.
 */
export function startingChoice(
  provider: string,
  ids: readonly string[],
): StartingChoice | undefined {
  if (provider === "openai" || provider === "openai-codex") {
    const modelId = newestOf(/^gpt-[\d.]+-terra$/, ids);
    return modelId === undefined
      ? undefined
      : { modelId, thinking: "low", answerLength: "low" };
  }
  if (provider === "anthropic") {
    const modelId = newestOf(/^claude-sonnet-[\d-]+$/, ids);
    return modelId === undefined ? undefined : { modelId, thinking: "low" };
  }
  return undefined;
}

/**
 * Follows sign-ins from now on. A newly connected provider starts with a few of its models in the picker, and once any
 * real provider is connected the built-in echo model stops answering: what still uses it moves to the new default.
 */
export async function followConnections(options: {
  preferences: PreferencesStore;
  providers: ProviderHost;
  /** Moves the conversations and projects set to the built-in model to the new default. */
  leaveBuiltin: () => Promise<unknown>;
  log: Logger;
}): Promise<void> {
  const { preferences, providers, leaveBuiltin, log } = options;
  const real = (state: ProviderState) =>
    new Set(
      state.providers
        .filter((item) => !item.builtin && item.connected !== undefined)
        .map((item) => item.id),
    );

  /** The new default: the owner's preferred start for a provider just signed in to, else the picker's first model. */
  const choose = async (state: ProviderState, added: readonly string[]) => {
    const { model, defaultModel } = state;
    if (
      model.provider !== defaultModel.provider ||
      model.modelId !== defaultModel.modelId
    )
      return;
    for (const provider of added) {
      const choice = startingChoice(
        provider,
        providers.modelsOf(provider).map((item) => item.id),
      );
      if (choice === undefined) continue;
      const { modelId, thinking, answerLength } = choice;
      await providers.chooseModel({ provider, modelId });
      await providers.chooseThinking(thinking).catch(() => undefined);
      if (answerLength !== undefined)
        await providers.chooseOptions({ answerLength }).catch(() => undefined);
      return;
    }
    const enabled = preferences.value("models.enabled");
    const [first] = connectedOnly(
      Array.isArray(enabled) ? enabled : [],
      real(state),
    );
    if (first === undefined) return;
    const slash = first.indexOf("/");
    await providers.chooseModel({
      provider: first.slice(0, slash),
      modelId: first.slice(slash + 1),
    });
  };

  let before: Set<string> | undefined;
  await providers.subscribe((state) => {
    const now = real(state);
    const added =
      before === undefined ? [] : [...now].filter((id) => !before?.has(id));
    before = now;
    if (now.size === 0) return;
    void (async () => {
      for (const id of added) await seedPicker(preferences, providers, id);
      await choose(added.length > 0 ? await providers.state() : state, added);
      await leaveBuiltin();
    })().catch((error: unknown) =>
      log.warn("could not set up the newly connected provider's models", {
        error,
      }),
    );
  });
}
