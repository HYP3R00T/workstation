// When a message box takes the focus by itself.
import { type RefObject, useEffect, useRef } from "react";
import type { TokenInputHandle } from "./TokenInput.tsx";

/** What the page is doing, as far as taking focus away is concerned. */
export interface FocusSurroundings {
  /** The element that has focus now, if any. */
  active: { tagName: string; isContentEditable: boolean } | null;
  /** The composer's own box. */
  box: unknown;
  /** Whether text is selected on the page (a collapsed caret is not a selection). */
  selecting: boolean;
  /** Whether a dialog is open. */
  dialogOpen: boolean;
}

/**
 * Whether the composer may take focus after a conversation is shown: not while
 * someone is typing in another field, has a dialog open, or is selecting text.
 * Focus on a button or on nothing (the sidebar row just clicked) is fair game.
 */
export function mayFocusComposer(page: FocusSurroundings): boolean {
  if (page.dialogOpen || page.selecting) return false;
  const active = page.active;
  if (active === null || active === page.box) return true;
  if (active.isContentEditable) return false;
  return !["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
}

/** Reads the live page for `mayFocusComposer`. */
export function pageSurroundings(box: HTMLElement | null): FocusSurroundings {
  const active = document.activeElement;
  return {
    active:
      active instanceof HTMLElement && active !== document.body ? active : null,
    box,
    selecting: !(window.getSelection()?.isCollapsed ?? true),
    dialogOpen:
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
      ) !== null,
  };
}

/** Puts the cursor in the box, after what is typed there, when another draft shows in it; not while `place` is none. */
export function useBoxFocus(
  box: RefObject<TokenInputHandle | null>,
  place: string | undefined,
  length: number,
): void {
  const end = useRef(length);
  end.current = length;
  useEffect(() => {
    if (place === undefined) return;
    const frame = setTimeout(() => {
      const target = box.current;
      if (target && mayFocusComposer(pageSurroundings(target.element))) {
        target.focus({ preventScroll: true });
        target.setSelectionRange(end.current, end.current);
      }
    }, 0);
    return () => clearTimeout(frame);
  }, [box, place]);
}
