// The first screen in the window: a page of the app's own, which draws what it is told (screen.ts).
import type { BrowserWindow } from "electron";
import { CHANNELS, type Screen } from "../bridge.ts";
import { log } from "../places.ts";
import { looking } from "./screens.ts";

export class FirstScreen {
  /** What it says, or said last. */
  now: Screen = looking;
  /** Whether it shows, or is on its way. */
  isShown = false;
  readonly #window: BrowserWindow;
  readonly #url: string;

  constructor(window: BrowserWindow, url: string) {
    this.#window = window;
    this.#url = url;
  }

  show(screen: Screen): void {
    if (this.#window.isDestroyed()) return;
    const { title, busy, problem } = screen;
    if (
      title !== this.now.title ||
      busy?.text !== this.now.busy?.text ||
      problem !== this.now.problem
    )
      log.add(
        `screen: ${[title, busy?.text, problem].filter(Boolean).join(", ")}`,
      );
    this.now = screen;
    const page = this.#window.webContents;
    // While it still loads, it asks for the screen itself once it is there.
    if (this.isShown) page.send(CHANNELS.screen, screen);
    else page.loadURL(this.#url).catch(() => {});
    this.isShown = true;
  }
}
