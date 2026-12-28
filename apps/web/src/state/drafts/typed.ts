// Whether the page can open again by itself without anything getting lost. What stands in the message boxes, their files
// and the longer texts elsewhere are kept (drafts.ts) and come back. The rest is not, such as a short field or what is
// in a studio's screen: `losesNothing` says when there is none.
import { useEffect } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { filesKept } from "./draft-files.ts";
import { draftsWritten } from "./drafts.ts";

/** How long after the last key someone may still be typing. */
const PAUSE_MS = 2000;

/** What a new page would cut short, such as a recording. */
const underWay = new Set<symbol>();
/** Fields that something was typed in and that do not come back by themselves. */
const edited = new Set<HTMLElement>();
/** Frames that were clicked or typed in: what is in them, only they know. */
const entered = new Set<Element>();
let lastTyped = Number.NEGATIVE_INFINITY;

/** Marks what comes back as it was after a reload, with the fields in it. */
export const KEPT_BOX = { "data-kept-text": "" };

/** Forgets what is no longer on the page. */
function dropGone(set: Set<HTMLElement> | Set<Element>): void {
  for (const one of set) if (!one.isConnected) set.delete(one as HTMLElement);
}

const textIn = (field: HTMLElement): string =>
  "value" in field ? String(field.value) : (field.textContent ?? "");

if (typeof window !== "undefined") {
  // Only a file the browser had no room for. The app asks (window.ts there); a page cannot word the question itself.
  if (desktopApp !== undefined)
    window.addEventListener("beforeunload", (event) => {
      if (!filesKept()) event.preventDefault();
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

/** Whether the page can open again now without anything getting lost, or getting in the way of someone who types. */
export function losesNothing(): boolean {
  dropGone(edited);
  dropGone(entered);
  return (
    performance.now() - lastTyped > PAUSE_MS &&
    draftsWritten() &&
    filesKept() &&
    underWay.size === 0 &&
    entered.size === 0 &&
    [...edited].every((field) => textIn(field).trim() === "") &&
    document.querySelector('[data-slot="dialog-content"]') === null
  );
}

/** Keeps the page from opening again by itself while something is under way that would be cut short. */
export function useUnderWay(is: boolean): void {
  useEffect(() => {
    if (!is) return;
    const one = Symbol();
    underWay.add(one);
    return () => void underWay.delete(one);
  }, [is]);
}
