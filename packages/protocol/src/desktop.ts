// What the desktop app gives the page it shows, as `window.workstationDesktop`; a browser has none. The app checks what is
// asked, and answers only the owner's own Workstation: in a preview's window each of these fails. The page gets no files,
// no programs and no way to open anything.

export type AboutApp = {
  version: string;
  /** Whether the graphics card draws the window, and whether it will at the next start. */
  acceleration: { now: boolean; next: boolean };
  /** A newer version that waits for a new start. */
  newer?: string;
};

/**
 * After an update the window that is open is still the older app, so the page takes what came after the first version as
 * optional. The app itself gives all of it: `Required<DesktopApp>`.
 */
export type DesktopApp = {
  about(): Promise<AboutApp>;
  accelerate(on: boolean): Promise<AboutApp>;
  /** Marks misspelt words in the page. A browser does this by itself. */
  spelling?(on: boolean): Promise<void>;
  /** Closes the app and opens it again, in its newest version. */
  startAgain(): Promise<void>;
  onChange(listener: (about: AboutApp) => void): void;
};
