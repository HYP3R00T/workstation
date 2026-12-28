// What the app and a studio's frame say to each other, over a port only the two of them have.
import type { PagePart, StudioInfo } from "@workstation/protocol";

/** One thing a frame draws. */
export type StudioPart =
  | { kind: "screen"; id: string; props: { params: Record<string, string> } }
  | { kind: "widget"; id: string; props: { projectId?: string } }
  | {
      kind: "card";
      /** The tool, without the studio's prefix. */
      id: string;
      props: {
        name: string;
        args: Record<string, unknown>;
        result?: string;
        data?: unknown;
        isError?: boolean;
        running: boolean;
      };
    };

/** How the app looks now, which the frame takes over. */
export type Look = {
  classes: string;
  style: string;
  motion: string;
  uiFont: string;
  codeFont: string;
};

export type ToFrame =
  | {
      say: "start";
      studio: StudioInfo;
      code: string;
      css: string;
      /** The start of the address of a file it shows. */
      media: string;
      look: Look;
      /** Nothing: it only tells what the studio has. */
      part?: StudioPart;
    }
  | { say: "part"; part: StudioPart }
  /** The person points at things in it, or stops. */
  | { say: "point"; on: boolean }
  /** Back or forward to a place its page said it `moved` to; 0 is how it opened. */
  | { say: "go"; to: number }
  | { say: "look"; look: Look }
  | { say: "studio"; studio: StudioInfo }
  /** Whether the person sees it: one they left stays loaded for when they come back (kept-studios.ts). */
  | { say: "shown"; on: boolean }
  | { say: "event"; type: string; data: unknown }
  | { say: "answer"; id: number; value?: unknown; problem?: string };

/** What a studio's screens may ask of the app; everything else they do inside their frame. */
export type Asks = {
  api: { method: string; path: string; body?: unknown };
  /** The same for a page's own `fetch`: a refusal is an answer too. */
  fetch: { method: string; path: string; body?: unknown };
  workstation: { path: string };
  /** Does an action and gives its words and its data. */
  run: { name: string; args?: Record<string, unknown> };
  stopJob: { job: number };
  /** A file of the studio, as bytes. */
  file: { path: string };
  /** Does it as a button does: the app says what came of it. */
  press: { name: string; args?: Record<string, unknown> };
};

export type Ask = {
  [Name in keyof Asks]: { say: "ask"; id: number; what: Name } & Asks[Name];
}[keyof Asks];

/** What a studio adds to the app, by the names it gave them. */
export type Added = {
  screens: { id: string; title: string }[];
  cards: string[];
  widgets: string[];
};

export type FromFrame =
  | Ask
  | ({ say: "added" } & Added)
  | { say: "failed"; problem: string }
  | { say: "drawn" }
  | { say: "height"; height: number }
  | { say: "open"; screen: string; params?: Record<string, string> }
  | { say: "conversation"; id: number; draft?: string }
  | { say: "select"; selection?: { label: string; detail?: string } }
  /** What the person pointed at; nothing when they want to stop. */
  | { say: "picked"; part: PagePart | undefined }
  | { say: "link"; url: string }
  /** The person pressed something in it. */
  | { say: "used" }
  /** They want back (-1) or forward (1), with the mouse's side buttons or the keys. */
  | { say: "side"; by: -1 | 1 }
  /** Its page went to a new place of its own, or asks to go back (`history.back()`). */
  | { say: "moved"; to: number }
  | { say: "back"; by: number }
  | {
      say: "key";
      key: string;
      code: string;
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
    }
  | { say: "error"; where: string; message: string; stack: string };
