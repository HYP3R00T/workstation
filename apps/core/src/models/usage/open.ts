// Puts the meters round the owner's models as Core starts: the subscriptions' plans, then what paid keys cost.
import type { Logger } from "../../base/logging/logger.ts";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import type { Home } from "../../base/storage/home.ts";
import type { ActivityLog } from "../../conversation/usage/activity-log.ts";
import type { ProviderHost } from "../providers/host.ts";
import { Spending } from "./spending.ts";
import { Subscriptions, type SubscriptionsOptions } from "./subscriptions.ts";

export async function openMeters(options: {
  home: Pick<Home, "subscriptions" | "spending">;
  providers: ProviderHost;
  preferences: PreferencesStore;
  activity: ActivityLog;
  /** The models the owner may move to: none of a program that agents do not run on now. */
  picker: () => readonly string[];
  /** The several accounts of Claude Code: which one answers, from what share on it is full, and who is told then. */
  claude: Required<Pick<SubscriptionsOptions, "accountOf" | "onHigh">> & {
    switchAt: (provider: string) => number | undefined;
  };
  log: Logger;
}): Promise<{ subscriptions: Subscriptions; spending: Spending }> {
  const { home, providers, preferences, activity, picker, claude, log } =
    options;
  const { models } = providers;
  const isSubscription = (id: string) => providers.isSubscription(id);
  const subscriptions = await Subscriptions.open({
    path: home.subscriptions,
    models,
    picker,
    accountOf: claude.accountOf,
    onHigh: claude.onHigh,
    switchAt: (provider) =>
      claude.switchAt(provider) ?? Number(preferences.value("usage.switchAt")),
    onSwitch: (from, to, why) =>
      activity.add({
        at: Date.now(),
        kind: "switch",
        title: from,
        model: to,
        text: why,
      }),
    isSubscription,
    log,
  });
  const spending = await Spending.open({
    path: home.spending,
    models,
    limits: () => ({
      day: Number(preferences.value("spending.day")) || 0,
      month: Number(preferences.value("spending.month")) || 0,
      share: Number(preferences.value("spending.share")) || 100,
    }),
    isSubscription,
    planOf: (model) => subscriptions.planOf(model),
    log,
  });
  return { subscriptions, spending };
}
