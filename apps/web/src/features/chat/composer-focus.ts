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
