// Showing one setting on a Preferences page that was just opened: from a search, the command palette, or what needs it.

const FLASH = ["ring-2", "ring-ring", "rounded-md", "bg-muted/50"];

/** Brings the row back while what is above it still loads and pushes it away, until someone scrolls or clicks. */
function follow(row: HTMLElement) {
  const stop = new AbortController();
  for (const event of ["wheel", "pointerdown", "keydown", "touchstart"])
    window.addEventListener(event, () => stop.abort(), {
      signal: stop.signal,
      capture: true,
      passive: true,
    });
  let last = Number.NaN;
  let looks = 0;
  const look = () => {
    if (stop.signal.aborted) return;
    if (!row.isConnected || ++looks > 20) return stop.abort();
    const { top, bottom } = row.getBoundingClientRect();
    // At rest, and not in view.
    if (top === last && (top < 80 || bottom > window.innerHeight - 80))
      row.scrollIntoView({ block: "center", behavior: "smooth" });
    last = top;
    setTimeout(look, 150);
  };
  look();
}

/** Scrolls a setting's row into view on its page and highlights it for a moment. */
export function revealSetting(key: string) {
  let tries = 0;
  const find = () => {
    const row = document.querySelector<HTMLElement>(
      `[data-setting="${CSS.escape(key)}"]`,
    );
    if (row === null) {
      if (++tries < 20) setTimeout(find, 50);
      return;
    }
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    follow(row);
    row.classList.add(...FLASH);
    setTimeout(() => row.classList.remove(...FLASH), 1600);
  };
  find();
}
