// Which way news reaches the owner: a toast inside the app, a notification of the computer, or none.

/** What Preferences, Behaviour says. */
export type Ways = { inApp: boolean; desktop: boolean };

/**
 * The way for one piece of news. With both on, a toast while the owner is here and a notification of the computer
 * while they are elsewhere, never both. What they are looking at already needs neither; what is open in a window they
 * left does, as they may come back to it much later.
 */
export function wayFor(
  { inApp, desktop }: Ways,
  {
    here,
    onScreen,
  }: {
    /** This window is the one in front. */
    here: boolean;
    /** What the news is about is open in this window. */
    onScreen: boolean;
  },
): "toast" | "desktop" | undefined {
  if (here && onScreen) return undefined;
  if (desktop && !(here && inApp)) return "desktop";
  return inApp ? "toast" : undefined;
}
