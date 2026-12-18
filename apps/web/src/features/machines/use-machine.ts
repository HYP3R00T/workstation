// The machine's load and today's tokens, read from Core on one timer each however many parts of the page show them
// (the status bar, Home and Activity all do): a second reader shares the first one's result instead of polling again.
// Reading stops while the page is hidden and while nothing shows them.
import type { UsageDay, UsageSummary } from "@workstation/protocol";
import { useSyncExternalStore } from "react";

export type MachineLoad = {
  hostname: string;
  /** Logical CPUs. */
  cores?: number;
  /** Percent, from the one-minute load average over the CPU count. */
  cpu: number;
  memoryUsed: number;
  memoryTotal: number;
  /** The disk that holds the home folder, when Core could read it. */
  diskUsed?: number;
  diskTotal?: number;
};

function polled<T>(url: string, every: number) {
  let value: T | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<() => void>();
  const read = async () => {
    if (document.visibilityState !== "visible") return;
    const response = await fetch(url).catch(() => undefined);
    if (response?.ok !== true) return;
    value = (await response.json()) as T;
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
  return () => useSyncExternalStore(subscribe, () => value);
}

const machine = polled<MachineLoad>("/api/machine", 5000);
const usage = polled<UsageSummary>("/api/usage", 60_000);
const fortnight = polled<{ days: UsageDay[] }>(
  "/api/usage/days?count=14",
  60_000,
);

export function useMachine(): MachineLoad | undefined {
  return machine();
}

/** "11.2G": bytes as gigabytes. */
export function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)}G`;
}

/** Every token spent on this machine, read from Core each minute. */
export function useUsageTotal(): UsageSummary | undefined {
  return usage();
}

/** The last fourteen days' spend, today last, read from Core each minute. */
export function useUsageDays(): UsageDay[] | undefined {
  return fortnight()?.days;
}
