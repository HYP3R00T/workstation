// Whether the owner moved the focus with the keyboard just now. The browser also calls focus "visible" when a page
// puts it somewhere itself, as a dialog does on opening, and a card that opens on focus would then open on its own.

let pressed = 0;
if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Tab" || event.key.startsWith("Arrow"))
        pressed = event.timeStamp;
    },
    true,
  );

/** True within a moment of Tab or an arrow key: long enough for the delay before a card opens. */
export function keyboardMoved(now = performance.now()): boolean {
  return pressed > 0 && now - pressed < 1000;
}
