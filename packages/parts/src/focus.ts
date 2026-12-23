// Keeps the keyboard on a thing that its keys moved: drawn again in another place it is a new element, and the browser
// would drop the focus.
import { type RefObject, useCallback, useEffect, useRef } from "react";

/** The keys that move a thing, as `aria-keyshortcuts` names them. */
export const MOVE_KEYS = ["Up", "Down", "Left", "Right"]
  .map((way) => `Shift+Arrow${way}`)
  .join(" ");

/** Gives what to call with the id of a thing about to be moved. Things carry it in `attribute`, where the focus is. */
export function useKeptFocus(
  root: RefObject<HTMLElement | null>,
  attribute: string,
): (id: string | number) => void {
  const kept = useRef<string>(undefined);
  useEffect(() => {
    const forget = () => {
      kept.current = undefined;
    };
    window.addEventListener("pointerdown", forget, true);
    return () => window.removeEventListener("pointerdown", forget, true);
  }, []);
  // After every drawing: what was moved may come back only once it is saved.
  useEffect(() => {
    if (kept.current === undefined) return;
    const now = document.activeElement;
    const thing = root.current?.querySelector<HTMLElement>(
      `[${attribute}="${CSS.escape(kept.current)}"]`,
    );
    if (now === null || now === document.body) thing?.focus();
    else if (now !== thing) kept.current = undefined;
  });
  return useCallback((id) => {
    kept.current = String(id);
  }, []);
}
