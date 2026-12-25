// Scrolling with the middle mouse button: click it, move the mouse, click again. Chromium has it on Windows only, as on
// Linux that button pastes the selected text. Here it does both: it pastes in a text field and scrolls everywhere else.
import { app } from "electron";

/**
 * Runs in each frame, a studio's too.
 *
 * In a text field, Chromium left to itself scrolls as well as pasting, and pastes again with the click that ends it.
 * Refusing the press stops the scrolling, not the paste, which then needs the focus and the caret put at the mouse.
 *
 * In a frame with nothing to scroll, such as a card on Home, it does nothing. So the page around it is told of the press,
 * and of the mouse until the button is let go, and scrolls instead (scroll-around.ts).
 */
const IN_EACH_FRAME = `(() => {
  const middle = (event) => {
    const at = event.composedPath()[0];
    return event.button === 1 && at instanceof Element ? at : undefined;
  };
  addEventListener("mousedown", (event) => {
    const field = middle(event)?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
    if (!field) return;
    event.preventDefault();
    field.focus({ preventScroll: true });
    const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (caret === null) return;
    const { offsetNode, offset } = caret;
    if (offsetNode === field && "setSelectionRange" in field) {
      // Some kinds of input have no caret to put.
      try { field.setSelectionRange(offset, offset); } catch {}
    } else if (field.isContentEditable && field.contains(offsetNode))
      getSelection()?.collapse(offsetNode, offset);
  }, true);
  if (parent === self || parent !== top) return;
  const scrolls = (element) => {
    const { overflowX, overflowY } = getComputedStyle(element);
    const root = element === document.scrollingElement;
    const may = (overflow) => /auto|scroll/.test(overflow) || (root && overflow === "visible");
    return (
      (may(overflowY) && element.scrollHeight > element.clientHeight) ||
      (may(overflowX) && element.scrollWidth > element.clientWidth)
    );
  };
  addEventListener("mousedown", (event) => {
    const at = middle(event);
    if (at === undefined || event.defaultPrevented || at.closest("a[href]")) return;
    for (let one = at; one; one = one.parentElement ?? one.getRootNode().host)
      if (scrolls(one)) return;
    const tell = ({ type, screenX, screenY }) =>
      parent.postMessage({ workstationMiddleButton: [type, screenX, screenY] }, "*");
    const more = new AbortController();
    const until = { capture: true, signal: more.signal };
    tell(event);
    addEventListener("mousemove", tell, until);
    addEventListener("mouseup", (end) => {
      if (end.button !== 1) return;
      tell(end);
      more.abort();
    }, until);
  });
})()`;

/** Turns it on for every window; before the app is ready. */
export function scrollWithMiddleClick(): void {
  app.commandLine.appendSwitch(
    "enable-blink-features",
    "MiddleClickAutoscroll",
  );
  app.on("web-contents-created", (_event, page) => {
    page.on("frame-created", (_event, { frame }) => {
      frame?.on("dom-ready", () => {
        // A frame that is gone by now needs it no more.
        frame.executeJavaScript(IN_EACH_FRAME).catch(() => {});
      });
    });
  });
}
