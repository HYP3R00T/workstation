// What passes between the app and its own pages: names and shapes, for both sides. What the page of Core gets is in the
// protocol package (desktop.ts), which that page reads too.

/** The first screen, as the app tells it to be. It only draws this. */
export type Screen = {
  title: string;
  text: string;
  /** What to know before pressing the button. */
  note?: string;
  /** For the owner to run in a terminal. */
  commands?: string[];
  /** What went wrong, and what to do. */
  problem?: string;
  button?: { label: string; deed: ScreenDeed };
  /** While something is under way. `part` is from 0 to 1, when it can be told. */
  busy?: { text: string; part?: number };
};
export type ScreenDeed = "install" | "start" | "look";

export const CHANNELS = {
  screen: "screen",
  screenNow: "screen:now",
  screenDo: "screen:do",
  about: "app:about",
  aboutChanged: "app:changed",
  accelerate: "app:accelerate",
  spelling: "app:spelling",
  again: "app:again",
  findOpen: "find:open",
  findLook: "find:look",
  findCount: "find:count",
  findClose: "find:close",
} as const;

/** A new search, or the next or previous place of the same one. */
export type FindStep = "new" | "next" | "previous";
export type FindCount = { at: number; all: number };
export type FindBridge = {
  look(text: string, step: FindStep): void;
  close(): void;
  onCount(listener: (count: FindCount) => void): void;
  onOpen(listener: (colours: Record<string, string>) => void): void;
};
export type ScreenBridge = {
  now(): Promise<Screen>;
  do(deed: ScreenDeed): Promise<void>;
  onChange(listener: (screen: Screen) => void): void;
};
