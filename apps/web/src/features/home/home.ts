// Home's choices, kept in this browser: which cards show below the fold and in what order, the scene, and the
// greeting.
import { useSyncExternalStore } from "react";
import type { SceneId } from "./Scene.tsx";

export const HOME_CARDS = [
  { id: "working", title: "Working now" },
  { id: "usage", title: "Usage" },
  { id: "projects", title: "Projects" },
  { id: "git", title: "Git activity" },
  { id: "pulls", title: "Pull requests" },
  { id: "issues", title: "Issues" },
  { id: "machine", title: "This computer" },
  { id: "studios", title: "Studios" },
  { id: "inbox", title: "Inbox" },
  { id: "schedules", title: "Coming up" },
  { id: "results", title: "Latest results" },
] as const;

export type CardId = (typeof HOME_CARDS)[number]["id"];
export type Greeting = "question" | "athena" | "none";
export type HomeLayout = {
  order: CardId[];
  hidden: CardId[];
  scene: SceneId;
  greeting: Greeting;
  /** The owner's name, for the greeting; empty leaves it out. */
  name: string;
};

const SCENE_IDS: readonly SceneId[] = [
  "city",
  "mountains",
  "hills",
  "coast",
  "own",
  "none",
];
const GREETINGS: readonly Greeting[] = ["question", "athena", "none"];

const KEY = "workstation.home.v2";
const ALL = HOME_CARDS.map((card) => card.id);

/** A stored layout made whole: unknown cards dropped, new ones placed after the card they follow by default. */
export function layoutFrom(value: unknown): HomeLayout {
  const known = (list: unknown): CardId[] =>
    Array.isArray(list)
      ? list.filter((id): id is CardId => ALL.includes(id as CardId))
      : [];
  const raw = (value ?? {}) as {
    order?: unknown;
    hidden?: unknown;
    scene?: unknown;
    greeting?: unknown;
    name?: unknown;
  };
  const order = [...new Set(known(raw.order))];
  for (const [index, id] of ALL.entries()) {
    if (order.includes(id)) continue;
    const before = ALL.slice(0, index).findLast((other) =>
      order.includes(other),
    );
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
  }
  return {
    order,
    hidden:
      raw.hidden === undefined ? ["results"] : [...new Set(known(raw.hidden))],
    scene: SCENE_IDS.includes(raw.scene as SceneId)
      ? (raw.scene as SceneId)
      : "city",
    greeting: GREETINGS.includes(raw.greeting as Greeting)
      ? (raw.greeting as Greeting)
      : "question",
    name: typeof raw.name === "string" ? raw.name.slice(0, 60) : "",
  };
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
