// Home's cards: which show and in what order, kept in this browser.
import { useSyncExternalStore } from "react";

export const HOME_CARDS = [
  { id: "needs", title: "Needs you" },
  { id: "working", title: "Working now" },
  { id: "results", title: "Latest results" },
  { id: "inbox", title: "Inbox" },
  { id: "projects", title: "Projects" },
  { id: "schedules", title: "Coming up" },
] as const;

export type CardId = (typeof HOME_CARDS)[number]["id"];
export type HomeLayout = { order: CardId[]; hidden: CardId[] };

const KEY = "workstation.home.v1";
const ALL = HOME_CARDS.map((card) => card.id);

/** A stored layout made whole: unknown cards dropped, new ones added at the end. */
export function layoutFrom(value: unknown): HomeLayout {
  const known = (list: unknown): CardId[] =>
    Array.isArray(list)
      ? list.filter((id): id is CardId => ALL.includes(id as CardId))
      : [];
  const raw = (value ?? {}) as { order?: unknown; hidden?: unknown };
  const order = [...new Set(known(raw.order))];
  for (const id of ALL) if (!order.includes(id)) order.push(id);
  return { order, hidden: [...new Set(known(raw.hidden))] };
}

function read(): HomeLayout {
  try {
    return layoutFrom(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return layoutFrom(undefined);
  }
}

let layout = read();
const listeners = new Set<() => void>();

export function setHome(next: HomeLayout): void {
  layout = layoutFrom(next);
  localStorage.setItem(KEY, JSON.stringify(layout));
  for (const listener of listeners) listener();
}

export function useHome(): HomeLayout {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => layout,
  );
}
