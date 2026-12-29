// The window on the owner's Workstation: Core's page, or the first screen while there is none to show (opening.ts).
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  screen as monitors,
  nativeTheme,
  type WebContents,
} from "electron";
import type { Place } from "../arguments.ts";
import { FindBar } from "../find/find-bar.ts";
import { FirstScreen } from "../first-screen/first-screen.ts";
import { crashed } from "../first-screen/screens.ts";
import { keep, log, settings } from "../places.ts";
import { guardPage, guardSession } from "../safety/guard.ts";
import { bringKeys } from "./keys.ts";
import { Leaving } from "./leaving.ts";
import { Opening } from "./opening.ts";

/** The app's own files: beside this one once it is bundled. */
const OWN = pathToFileURL(`${__dirname}/`).href;
const SCREEN = `${OWN}screen.html`;

/** The place it had, if a monitor still shows it. */
function placeBefore(): Electron.Rectangle | { width: number; height: number } {
  const before = settings().window;
  if (before === undefined) return { width: 1280, height: 860 };
  const { x, y, width, height } = before;
  const { workArea } = monitors.getDisplayMatching(before);
  const seen =
    x < workArea.x + workArea.width - 80 &&
    x + width > workArea.x + 80 &&
    y >= workArea.y - 20 &&
    y < workArea.y + workArea.height - 40;
  return seen ? { x, y, width, height } : { width, height };
}

export class CoreWindow {
  readonly window: BrowserWindow;
  readonly contents: WebContents;
  readonly first: FirstScreen;
  readonly opening: Opening;
  readonly leaving: Leaving;

  constructor({ route }: Place) {
    const looks = {
      ...{ minWidth: 380, minHeight: 360 },
      icon: join(__dirname, "icon.png"),
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#18181a" : "#ffffff",
    };
    const webPreferences: Electron.WebPreferences = {
      preload: join(__dirname, "preload.js"),
      ...{ sandbox: true, contextIsolation: true, nodeIntegration: false },
      ...{ webviewTag: false, devTools: false, spellcheck: true },
      autoplayPolicy: "document-user-activation-required",
    };
    this.window = new BrowserWindow({
      ...{ ...placeBefore(), ...looks, webPreferences },
      title: app.getName(),
    });
    this.contents = this.window.webContents;
    const page = this.contents;
    this.first = new FirstScreen(this.window, SCREEN);
    this.opening = new Opening(this.window, this.first, route);
    this.leaving = new Leaving(this.window);
    const origin = () => this.opening.page.origin;
    guardSession(page.session, origin, OWN);
    guardPage(page, origin);
    const find = new FindBar(this.window, page, OWN);
    this.window.on("focus", () => find.focus());
    bringKeys(this.window, page, {
      find: () => {
        if (!this.first.isShown) find.open();
      },
      reload: () => this.leaving.reload(),
    });
    page.on("render-process-gone", (_event, { reason }) => {
      if (reason === "clean-exit") return;
      log.add(`the page's process ended: ${reason}`);
      this.first.isShown = false;
      this.first.show(crashed);
    });
    if (settings().window?.maximized) this.window.maximize();
    this.window.on("focus", () => this.opening.check());
    this.window.on("close", () => this.#keepPlace());
    void this.opening.look();
  }

  #keepPlace(): void {
    keep({
      window: {
        ...this.window.getNormalBounds(),
        maximized: this.window.isMaximized(),
      },
    });
  }

  /** Whether what a page asks comes from this window's own page, and not from a frame in it. */
  isFrom(event: Electron.IpcMainInvokeEvent, screen: boolean): boolean {
    const { sender, senderFrame } = event;
    if (sender !== this.contents || senderFrame === null) return false;
    if (senderFrame !== sender.mainFrame) return false;
    return screen
      ? senderFrame.url.startsWith(SCREEN)
      : new URL(senderFrame.url).origin === this.opening.page.origin;
  }

  /** Another start of the app, or a command, asked for this window. */
  come(route?: string): void {
    this.opening.again();
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
    // Wayland lets no program take the focus unasked; a window that comes anew gets it.
    setTimeout(() => {
      if (this.window.isDestroyed() || this.window.isFocused()) return;
      this.window.hide();
      this.window.show();
    }, 300);
    if (route !== undefined) this.opening.go(route);
  }
}
