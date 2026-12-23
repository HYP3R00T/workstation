// What passes between the app and its pages: names and shapes, for both sides. The page of Core gets a few small things
// about the app itself. It gets no files, no programs and no way to open anything.

/** The first screen, as the app tells it to be. It only draws this. */
export type Screen = {
  title: string;
  text: string;
  /** What went wrong, and what to do. */
  problem?: string;
  button?: { label: string; deed: ScreenDeed };
  /** While something is under way. `part` is from 0 to 1, when it can be told. */
  busy?: { text: string; part?: number };
};
export type ScreenDeed = "install" | "start" | "look";

export type AboutApp = {
  version: string;
  /** Whether the graphics card draws the window, and whether it will at the next start. */
  acceleration: { now: boolean; next: boolean };
  /** A newer version that waits for a new start. */
  newer?: string;
};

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

/** `window.workstationDesktop` in the page of Core. The page has its own copy of this shape (lib/desktop-app.ts). */
export type PageBridge = {
  about(): Promise<AboutApp>;
  accelerate(on: boolean): Promise<AboutApp>;
  /** Marks misspelt words in the page. */
  spelling(on: boolean): Promise<void>;
  /** Closes the app and opens it again, in its newest version. */
  startAgain(): Promise<void>;
  onChange(listener: (about: AboutApp) => void): void;
};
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
