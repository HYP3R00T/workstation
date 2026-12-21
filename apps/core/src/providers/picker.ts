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
