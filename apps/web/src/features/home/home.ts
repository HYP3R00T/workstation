// Home's look, kept in this browser: the scene, the greeting and the clock. Its widgets are arranged in Core
// (features/widgets/surfaces.ts).
import { useSyncExternalStore } from "react";
import type { SceneId } from "./Scene.tsx";

export type Greeting = "question" | "athena" | "own" | "none";
type HomeLook = {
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
  home: HomeLook,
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
/** A stored look made whole. */
export function lookFrom(value: unknown): HomeLook {
  const raw = (value ?? {}) as {
    scene?: unknown;
    greeting?: unknown;
    words?: unknown;
    clock?: unknown;
  };
  return {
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

function read(): HomeLook {
  try {
    return lookFrom(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return lookFrom(undefined);
  }
}

let look = read();
const listeners = new Set<() => void>();

export function setHome(next: HomeLook): void {
  look = lookFrom(next);
  localStorage.setItem(KEY, JSON.stringify(look));
  for (const listener of listeners) listener();
}

export function useHome(): HomeLook {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => look,
  );
}
