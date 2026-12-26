// Back and forward as the person asks for them: a mouse's side buttons, and Alt with an arrow.

const isMac = /Mac/.test(navigator.platform);

/** Hears them in place of the browser, on this page; `go` gets -1 for back and 1 for forward. */
export function onBackOrForward(go: (by: -1 | 1) => void): () => void {
  const onMouse = (event: MouseEvent) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    go(event.button === 3 ? -1 : 1);
  };
  const onKey = (event: KeyboardEvent) => {
    // On a Mac these keys move the caret by a word.
    if (isMac || event.defaultPrevented || !event.altKey) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    go(event.key === "ArrowLeft" ? -1 : 1);
  };
  // Before anything on the page that keeps the mouse to itself, such as pointing at a part.
  window.addEventListener("mouseup", onMouse, true);
  window.addEventListener("keydown", onKey);
  return () => {
    window.removeEventListener("mouseup", onMouse, true);
    window.removeEventListener("keydown", onKey);
  };
}
