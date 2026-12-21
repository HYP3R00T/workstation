// The model picker (`models.enabled`) holds only models of connected providers: Core drops the rest when it starts
// and whenever a provider is disconnected.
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

/** The starter models of `provider` among `ids`, as picker refs ("provider/model"), best first. */
export function starterModels(
  provider: string,
  ids: readonly string[],
): string[] {
  const refs: string[] = [];
  for (const family of STARTERS[provider] ?? []) {
    let best: string | undefined;
    for (const id of ids)
      if (family.test(id) && (best === undefined || newer(id, best))) best = id;
    if (best !== undefined) refs.push(`${provider}/${best}`);
  }
  return refs;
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
  const newest = (family: RegExp) => {
    let best: string | undefined;
    for (const id of ids)
      if (family.test(id) && (best === undefined || newer(id, best))) best = id;
    return best;
  };
  if (provider === "openai" || provider === "openai-codex") {
    const modelId = newest(/^gpt-[\d.]+-terra$/);
    return modelId === undefined
      ? undefined
      : { modelId, thinking: "low", answerLength: "low" };
  }
  if (provider === "anthropic") {
    const modelId = newest(/^claude-sonnet-[\d-]+$/);
    return modelId === undefined ? undefined : { modelId, thinking: "low" };
  }
  return undefined;
}
