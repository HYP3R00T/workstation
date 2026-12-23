import { createStore } from "@/lib/store.ts";

export type Tab = "all" | "failed" | "record";

const TAB_KEY = "workstation.activity.tab";

export const tabStore = createStore<Tab>(
  (() => {
    const stored = localStorage.getItem(TAB_KEY);
    // "errors" was a tab of its own once.
    return stored === "record"
      ? "record"
      : stored === "errors" || stored === "failed"
        ? "failed"
        : "all";
  })(),
);

export const setTab = (next: Tab) => {
  tabStore.set(next);
  localStorage.setItem(TAB_KEY, next);
};

export const TITLES: Record<Tab, string> = {
  all: "Everything",
  failed: "Failed",
  record: "Record",
};
