// The machine's load and today's tokens, read from Core on one timer each however many parts of the page show them
// (the status bar and Home both do): a second reader shares the first one's result instead of polling again.
// Reading stops while the page is hidden and while nothing shows them.

import type {
  MachineLoad,
  SpendingState,
  SubscriptionUsage,
  UsageDay,
} from "@workstation/protocol";
import { useSyncExternalStore } from "react";
import { read as fetchJson } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { takeLoad } from "./load-readings.ts";

type Plain = string | number | boolean | undefined;

function polled<T>(url: string, every: number, onRead?: (value: T) => void) {
  let value: T | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<() => void>();
  const read = async () => {
    if (document.visibilityState !== "visible") return;
    const next = await fetchJson<T>(url);
    if (next === undefined) return;
    value = next;
    onRead?.(next);
    for (const listener of listeners) listener();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void read();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      void read();
      timer = setInterval(() => void read(), every);
      document.addEventListener("visibilitychange", onVisible);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  };
  return { read, subscribe, value: () => value };
}

type Polled<T> = ReturnType<typeof polled<T>>;

/** All of it. */
const useAll = <T>({ subscribe, value }: Polled<T>): T | undefined =>
  useSyncExternalStore(subscribe, value);

/** As often as Core looks, for the line in the status bar. */
const machine = polled<MachineLoad>("/api/machine", 1000, takeLoad);
const month = polled<{ days: UsageDay[] }>("/api/usage/days?count=30", 60_000);

const subscriptions = polled<{ subscriptions: SubscriptionUsage[] }>(
  "/api/usage/subscriptions",
  60_000,
);

const spending = polled<SpendingState>("/api/usage/spending", 30_000);

/** What paid keys cost today and this month, and the limits on it. */
export const useSpending = (): SpendingState | undefined => useAll(spending);

/** One fact about the computer. It is asked every second, so a part of the page takes only what it shows. */
export function useMachine<Fact extends Plain>(
  pick: (machine: MachineLoad) => Fact,
): Fact | undefined {
  return useSyncExternalStore(machine.subscribe, () => {
    const value = machine.value();
    return value === undefined ? undefined : pick(value);
  });
}

/** All that is known of the computer, drawn again every second. */
export const useWholeMachine = (): MachineLoad | undefined => useAll(machine);

/** "11.2 GB": bytes as gigabytes. */
export function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const tokens = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 0,
});

/** "80M": tokens, in few letters. */
export const compactTokens = (count: number) => tokens.format(count);

/** "9.0 of 32 GB": memory in use. */
export function memoryText(used: number, total: number): string {
  return `${(used / 1024 ** 3).toFixed(1)} of ${Math.round(total / 1024 ** 3)} GB`;
}

/** The last thirty days' spend, today last, read from Core each minute. */
export function useUsageDays(): UsageDay[] | undefined {
  return useAll(month)?.days;
}

/** Reads the days again now, for a page that shows them beside numbers it has just read. */
export const readUsageDays = month.read;

const NONE: SubscriptionUsage[] = [];

/** What each signed-in subscription has used, read from Core each minute: another list after each read. */
export function useSubscriptions(): SubscriptionUsage[] {
  return useAll(subscriptions)?.subscriptions ?? NONE;
}

/** Those but Claude's, whose accounts have their own place in the status bar. */
export function useOtherSubscriptions(): SubscriptionUsage[] {
  return useSubscriptions().filter(
    ({ provider }) => provider !== "claude-code",
  );
}

/** Reads them again now, once something changed what they say. */
export const readSubscriptions = subscriptions.read;

const changes = createStore(0);

/** Counts what Core said of changes in them, for what reads them by itself. */
export const usePlanChanges = changes.use;

/** Core said that they changed. */
export function plansChanged(): void {
  changes.set(changes.get() + 1);
  void readSubscriptions();
}

/** The share used from which new work goes to another subscription. */
export const useSwitchAt = (): number =>
  Number(usePreferences().value("usage.switchAt"));

/** The share used from which another Claude account answers. */
export const useClaudeSwitchAt = (): number =>
  Number(usePreferences().value("claudeCode.switchAt")) || 90;

/** The share of a subscription's fullest window, 100 once its limit is reached; undefined when nobody has said. */
export function fullest(item: SubscriptionUsage): number | undefined {
  if (item.out !== undefined) return 100;
  const known = item.windows.flatMap((window) => window.usedPercent ?? []);
  return known.length === 0 ? undefined : Math.max(...known);
}
