// What the desktop app (apps/desktop) gives the page it shows; nothing in a browser. The app checks what is asked, and
// answers only the owner's own Workstation: in a preview's window each of these fails.

export type AboutApp = {
  version: string;
  /** Whether the graphics card draws the window, and whether it will at the next start. */
  acceleration: { now: boolean; next: boolean };
  /** A newer version that waits for a new start. */
  newer?: string;
};

/** What came after the app's first version is optional: after an update, the window that is open is still the older app. */
type DesktopApp = {
  about(): Promise<AboutApp>;
  accelerate(on: boolean): Promise<AboutApp>;
  /** Marks misspelt words. A browser does this by itself. */
  spelling?(on: boolean): Promise<void>;
  /** Closes the app and opens it again, in its newest version. */
  startAgain(): Promise<void>;
  onChange(listener: (about: AboutApp) => void): void;
};

export const desktopApp: DesktopApp | undefined =
  typeof window === "undefined"
    ? undefined
    : (window as { workstationDesktop?: DesktopApp }).workstationDesktop;
