// Home's choices, kept in this browser: which cards show below the fold, the scene, and the greeting. The cards keep
// fixed places in fixed rows; hiding one lets the others in its row share the space.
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
export type Greeting = "question" | "athena" | "own" | "none";
export type HomeLayout = {
  hidden: CardId[];
  scene: SceneId;
  greeting: Greeting;
  /** The owner's own words, for the "own" greeting; {name} stands for their nickname. */
  words: string;
  /** Whether the day and time show above the greeting. */
  clock: boolean;
};

const SCENE_IDS: readonly SceneId[] = [
  "sand",
  "city",
  "mountains",
  "hills",
  "coast",
  "own",
  "none",
];
const GREETINGS: readonly Greeting[] = ["question", "athena", "own", "none"];

/** The own greeting before the owner writes one. */
export const OWN_WORDS = "Good to see you, {name}.";

/**
 * The line Home greets with, or undefined for none. The name is the nickname from Personalization's About you; when
 * there is none, the greeting reads without it.
 */
export function greetingText(
  home: HomeLayout,
  nickname: string | undefined,
  assistant: string,
): string | undefined {
  const name = nickname?.trim() ?? "";
  const named = name === "" ? "" : `, ${name}`;
  switch (home.greeting) {
    case "none":
      return undefined;
    case "athena":
      return `${assistant} is here${named}. What's next?`;
    case "own": {
      const words = (home.words.trim() === "" ? OWN_WORDS : home.words)
        .replaceAll(/,?\s*\{name\}/g, (match) =>
          name === "" ? "" : match.replace("{name}", name),
        )
        .trim();
      return words === "" ? undefined : words;
    }
    default:
      return `What should we work on${named}?`;
  }
}

const KEY = "workstation.home.v2";
const ALL = HOME_CARDS.map((card) => card.id);
const DEFAULT_HIDDEN: CardId[] = ["results"];

/**
 * Home's rows, top to bottom. Each row is its columns, and each column a stack of cards: Working now stands tall on
 * the left with Usage and Projects stacked beside it.
 */
const ROWS: CardId[][][] = [
  [["working"], ["usage", "projects"]],
  [["git"], ["pulls"], ["issues"]],
  [["studios"], ["machine"]],
  [["inbox"], ["schedules"]],
  [["results"]],
];

/** The rows with the hidden cards taken out: an empty column or row goes, and a lone stack spreads into columns. */
export function homeRows(hidden: readonly CardId[]): CardId[][][] {
  return ROWS.map((row) => {
    const columns = row
      .map((column) => column.filter((id) => !hidden.includes(id)))
      .filter((column) => column.length > 0);
    return columns.length === 1
      ? (columns[0] ?? []).map((id) => [id])
      : columns;
  }).filter((row) => row.length > 0);
}

/** A stored layout made whole: unknown cards dropped. */
export function layoutFrom(value: unknown): HomeLayout {
  const known = (list: unknown): CardId[] =>
    Array.isArray(list)
      ? list.filter((id): id is CardId => ALL.includes(id as CardId))
      : [];
  const raw = (value ?? {}) as {
    hidden?: unknown;
    scene?: unknown;
    greeting?: unknown;
    words?: unknown;
    clock?: unknown;
  };
  return {
    hidden:
      raw.hidden === undefined
        ? [...DEFAULT_HIDDEN]
        : [...new Set(known(raw.hidden))],
    scene: SCENE_IDS.includes(raw.scene as SceneId)
      ? (raw.scene as SceneId)
      : "sand",
    greeting: GREETINGS.includes(raw.greeting as Greeting)
      ? (raw.greeting as Greeting)
      : "question",
    words: typeof raw.words === "string" ? raw.words.slice(0, 80) : "",
    clock: raw.clock !== false,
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

/** The cards Home shows when nothing was changed. */
export function defaultHidden(): CardId[] {
  return [...DEFAULT_HIDDEN];
}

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
