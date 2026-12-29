// What the person pointed at on a studio's screen, a widget or a page, and nothing they did not point at. It goes with
// the next message, once; the person can take it off first.
import type { PagePart, StudioSelection } from "@workstation/protocol";
import { useSyncExternalStore } from "react";

let selection: StudioSelection | undefined;
const listeners = new Set<() => void>();

/** What makes up the selection, one for each press. */
let picks: readonly PagePart[] = [];
let pointing = false;

function set(
  next: StudioSelection | undefined,
  from: readonly PagePart[] = [],
) {
  selection = next;
  picks = from;
  for (const listener of listeners) listener();
}

/** The person took it off or left the screen, or it went with a message. */
export function dropSelection(): void {
  if (selection !== undefined) set(undefined);
}

/** Adds what the person pointed at to what they pointed at before, on the same screen. Pointing is then over. */
export function pick(studio: string, screen: string, part: PagePart): void {
  const same = selection?.studio === studio && selection.screen === screen;
  const all = [
    ...(same ? picks : []).filter(({ detail }) => detail !== part.detail),
    part,
  ];
  pointing = false;
  set(
    {
      studio,
      screen,
      label:
        `${part.label.slice(0, 190)}${all.length > 1 ? ` +${all.length - 1}` : ""}` ||
        "a part",
      detail: all
        .map(({ label, detail = "" }, at) => `${at + 1}. ${label}\n${detail}`)
        .join("\n\n")
        .slice(0, 20_000),
    },
    all,
  );
}

/** Whether the next press on a studio's screen or a widget picks what is there. */
export function setPointing(next: boolean): void {
  pointing = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSelection = () =>
  useSyncExternalStore(subscribe, () => selection);
export const usePicks = () => useSyncExternalStore(subscribe, () => picks);
export const pointingNow = () => pointing;

/** What a frame says was picked, as no more than it may be. */
export const asPart = (said: unknown): PagePart => {
  const { label, detail } = Object(said) as Record<string, unknown>;
  return {
    label: String(label ?? "").slice(0, 190) || "a part",
    box: { x: 0, y: 0, width: 0, height: 0 },
    detail: String(detail ?? "").slice(0, 5_000),
  };
};

export const usePointing = () =>
  useSyncExternalStore(subscribe, () => pointing);
