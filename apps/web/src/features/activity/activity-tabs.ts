import { createStore } from "@/lib/store.ts";

export type Tab = "all" | "failed" | "errors";

const TAB_KEY = "workstation.activity.tab";

export const tabStore = createStore<Tab>(
  (() => {
    const stored = localStorage.getItem(TAB_KEY);
    return stored === "errors" || stored === "failed" ? stored : "all";
  })(),
);

export const setTab = (next: Tab) => {
  tabStore.set(next);
  localStorage.setItem(TAB_KEY, next);
};

export const TITLES: Record<Tab, string> = {
  all: "Everything",
  failed: "Failed",
  errors: "Errors",
};
