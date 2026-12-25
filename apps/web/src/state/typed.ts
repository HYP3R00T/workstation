// What is typed or attached and not sent, so that no way of opening the page again loses it. The text of the message
// boxes is kept when the page goes, and given back to the box on screen once the page is there again: in a browser for
// the same tab only, in the desktop app also after it was closed. Everything else, such as attached files or a text
// typed in Preferences, cannot be kept: `losesNothing` says when there is none, and the desktop app asks about files
// before it closes.
import { useEffect, useRef } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { prefillComposer } from "./prefill.ts";

const KEY = "workstation.typed";
/** How long after the last key someone may still be typing. */
const PAUSE_MS = 2000;

const boxes = new Set<() => string>();
/** Message boxes with files that wait. */
const holding = new Set<symbol>();
/** What else a new page would cut short, such as a recording. */
const underWay = new Set<symbol>();
/** Fields other than the message boxes that something was typed in. */
const edited = new Set<HTMLElement>();
/** Frames that were clicked or typed in: what is in them, only they know. */
const entered = new Set<Element>();
const takers = new Set<() => void>();
let lastTyped = Number.NEGATIVE_INFINITY;

/** Marks a message box, whose text is kept (`useKeepTyped`). */
export const KEPT_BOX = { "data-kept-text": "" };

const filled = () =>
  [...boxes].map((read) => read()).filter((typed) => typed.trim() !== "");

/** What stands in the message boxes now. */
export const typedNow = (): string => filled().join("\n\n");

const store = () => (desktopApp === undefined ? sessionStorage : localStorage);

/** Forgets what is no longer on the page. */
function dropGone(set: Set<HTMLElement> | Set<Element>): void {
  for (const one of set) if (!one.isConnected) set.delete(one as HTMLElement);
}

const textIn = (field: HTMLElement): string =>
  "value" in field ? String(field.value) : (field.textContent ?? "");

if (typeof window !== "undefined") {
  // The app asks (window.ts there); a page cannot word the question itself.
  if (desktopApp !== undefined)
    window.addEventListener("beforeunload", (event) => {
      if (holding.size > 0) event.preventDefault();
    });
  window.addEventListener("pagehide", () => {
    // What was kept before and not given back yet stays.
    const text = [store().getItem(KEY) ?? "", ...filled()]
      .filter((part) => part !== "")
      .join("\n\n");
    if (text !== "") store().setItem(KEY, text);
  });
  // The browser brought the whole page back, with its boxes as they were.
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) store().removeItem(KEY);
  });
  document.addEventListener(
    "input",
    ({ target }) => {
      lastTyped = performance.now();
      if (
        target instanceof HTMLElement &&
        !edited.has(target) &&
        // A terminal's text is Core's.
        target.closest("[data-kept-text], .xterm") === null
      ) {
        dropGone(edited);
        edited.add(target);
      }
    },
    true,
  );
  // All that a page is told when someone goes into a frame.
  window.addEventListener("blur", () =>
    setTimeout(() => {
      const at = document.activeElement;
      if (at instanceof HTMLIFrameElement) entered.add(at);
    }),
  );
}

/** Gives the kept text to the message box on screen, or the next one. Once the page is where it was before. */
export function giveBackTyped(): void {
  const kept = store().getItem(KEY);
  if (kept === null) return;
  store().removeItem(KEY);
  prefillComposer(kept);
  for (const take of takers) take();
}

/** For a message box that takes text only as it opens: told when kept text comes later. */
export function onGivenBack(take: () => void): () => void {
  takers.add(take);
  return () => void takers.delete(take);
}

/** Whether the page can open again now without anything getting lost, or getting in the way of someone who types. */
export function losesNothing(): boolean {
  dropGone(edited);
  dropGone(entered);
  return (
    performance.now() - lastTyped > PAUSE_MS &&
    holding.size === 0 &&
    underWay.size === 0 &&
    // The texts of two boxes would come back as one.
    filled().length < 2 &&
    entered.size === 0 &&
    [...edited].every((field) => textIn(field).trim() === "") &&
    document.querySelector('[data-slot="dialog-content"]') === null
  );
}

function useIn(set: Set<symbol>, is: boolean): void {
  useEffect(() => {
    if (!is) return;
    const one = Symbol();
    set.add(one);
    return () => void set.delete(one);
  }, [set, is]);
}

/** Has the app ask before it closes while a message box holds files that were not sent. */
export const useHoldsFiles = (holds: boolean): void => useIn(holding, holds);

/** Keeps the page from opening again by itself while something is under way that would be cut short. */
export const useUnderWay = (is: boolean): void => useIn(underWay, is);

/** Has a message box's text kept. The box itself has the mark `KEPT_BOX`. */
export function useKeepTyped(text: string): void {
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    const read = () => latest.current;
    boxes.add(read);
    return () => void boxes.delete(read);
  }, []);
}
