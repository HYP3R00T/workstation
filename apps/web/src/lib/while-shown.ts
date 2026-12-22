/**
 * Keeps something open while the page is there: it is closed when the person leaves the page, and opened again when they
 * come back to it. A browser keeps a page it has left, with its event streams open, and allows six connections to one
 * address: after a few visits nothing would be left for the page that is shown, and all it asks for would wait for ever.
 */
export function whileShown(open: () => () => void): () => void {
  let close: (() => void) | undefined = open();
  const leave = () => {
    close?.();
    close = undefined;
  };
  const back = () => {
    close ??= open();
  };
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("pagehide", leave);
    window.removeEventListener("pageshow", back);
    leave();
  };
}
