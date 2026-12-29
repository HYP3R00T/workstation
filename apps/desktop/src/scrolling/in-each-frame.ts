// Runs in each frame, a studio's too, among the page's own code: middle-click.ts puts it there, so it imports nothing.
//
// In a text field, Chromium left to itself scrolls as well as pasting, and pastes again with the click that ends it.
// Refusing the press stops the scrolling, not the paste, which then needs the focus and the caret put at the mouse.
//
// In a frame with nothing to scroll, such as a card on Home, it does nothing. So the page around it is told of the
// press, and of the mouse until the button is let go, and scrolls instead (scroll-around.ts).

const FIELD =
  'input, textarea, [contenteditable]:not([contenteditable="false"])';

const middle = (event: MouseEvent): Element | undefined => {
  const at = event.composedPath()[0];
  return event.button === 1 && at instanceof Element ? at : undefined;
};

addEventListener(
  "mousedown",
  (event) => {
    const field = middle(event)?.closest<HTMLElement>(FIELD);
    if (!field) return;
    event.preventDefault();
    field.focus({ preventScroll: true });
    const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (caret === null) return;
    const { offsetNode, offset } = caret;
    if (
      offsetNode === field &&
      (field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement)
    ) {
      // Some kinds of input have no caret to put.
      try {
        field.setSelectionRange(offset, offset);
      } catch {}
    } else if (field.isContentEditable && field.contains(offsetNode))
      getSelection()?.collapse(offsetNode, offset);
  },
  true,
);

const scrolls = (element: Element): boolean => {
  const { overflowX, overflowY } = getComputedStyle(element);
  const root = element === document.scrollingElement;
  const may = (overflow: string) =>
    /auto|scroll/.test(overflow) || (root && overflow === "visible");
  return (
    (may(overflowY) && element.scrollHeight > element.clientHeight) ||
    (may(overflowX) && element.scrollWidth > element.clientWidth)
  );
};

/** What is around an element, also where that is the host of a shadow tree. */
const around = (element: Element): Element | null => {
  if (element.parentElement !== null) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
};

// Only in a frame right in the page.
if (parent !== self && parent === top)
  addEventListener("mousedown", (event) => {
    const at = middle(event);
    if (at === undefined || event.defaultPrevented || at.closest("a[href]"))
      return;
    for (let one: Element | null = at; one !== null; one = around(one))
      if (scrolls(one)) return;
    const tell = ({ type, screenX, screenY }: MouseEvent) =>
      parent.postMessage(
        { workstationMiddleButton: [type, screenX, screenY] },
        "*",
      );
    const more = new AbortController();
    const until = { capture: true, signal: more.signal };
    tell(event);
    addEventListener("mousemove", tell, until);
    addEventListener(
      "mouseup",
      (end) => {
        if (end.button !== 1) return;
        tell(end);
        more.abort();
      },
      until,
    );
  });
