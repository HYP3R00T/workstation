// The window on the owner's Workstation. It shows Core's page, or the first screen while there is none to show.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  screen as monitors,
  nativeTheme,
  type WebContents,
} from "electron";
import type { Place } from "../arguments.ts";
import { CHANNELS, type Screen, type ScreenDeed } from "../bridge.ts";
import {
  isInstalled,
  type Status,
  type Step,
  start,
  status,
} from "../core/command.ts";
import { CorePage } from "../core/core-page.ts";
import { fenceProblem } from "../core/fence-check.ts";
import { type CorePackage, install } from "../core/install.ts";
import { FindBar } from "../find/find-bar.ts";
import {
  crashed,
  during,
  failed,
  isBetween,
  looking,
  missing,
  notOpened,
  screenOf,
  stopped,
  unfenced,
  updating,
} from "../first-screen/screens.ts";
import {
  FOLDER,
  keep,
  log,
  PRIVATE_TMP,
  partIn,
  readJson,
  settings,
} from "../places.ts";
import { guardPage, guardSession } from "../safety/guard.ts";
import { bringKeys } from "./keys.ts";

/** How long an update may keep Core away. After that the screen offers Start, as for any Core that is stopped. */
const UPDATES_WITHIN_MS = 15 * 60_000;
/** How long the end of an update is waited for once Core is back: only then the desktop app is new too. */
const ENDS_WITHIN_MS = 10_000;

/** The app's own files: beside this one once it is bundled. */
const OWN = pathToFileURL(`${__dirname}/`).href;
const SCREEN = `${OWN}screen.html`;

const corePackage = () => readJson<CorePackage>(join(FOLDER, "core.json"));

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
  readonly #page: CorePage;
  #screen: Screen = looking;
  #busy = false;
  #route: string | undefined;

  constructor({ route }: Place) {
    this.#route = route;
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
    this.#page = new CorePage(page, (problem) => void this.#lost(problem));
    const origin = () => this.#page.origin;
    guardSession(page.session, origin, OWN);
    guardPage(page, origin);
    const find = new FindBar(this.window, page, OWN);
    this.window.on("focus", () => find.focus());
    bringKeys(this.window, page, {
      find: () => {
        if (!this.#onScreen) find.open();
      },
      reload: () => {
        this.#leaving = "reload";
        page.reload();
      },
    });
    page.on("did-navigate", () => {
      this.#leaving = undefined;
      this.#isAnswered = false;
    });
    page.on("render-process-gone", (_event, { reason }) => {
      if (reason === "clean-exit") return;
      log.add(`the page's process ended: ${reason}`);
      this.#onScreen = false;
      this.#show(crashed);
    });
    // The page asks to stay when files wait that were not sent. The owner decides, where it is they who leave.
    page.on("will-prevent-unload", (event) => {
      const how = this.#leaving;
      this.#leaving = undefined;
      if (how !== undefined && !CoreWindow.mustEnd) void this.#askToLeave(how);
      else event.preventDefault();
    });
    this.window.on("close", () => {
      if (!this.#isAnswered) this.#leaving = "close";
    });
    if (settings().window?.maximized) this.window.maximize();
    this.window.on("focus", () => {
      if (this.#onScreen && !this.#busy) void this.look();
    });
    this.window.on("close", () => this.#keepPlace());
    void this.look();
  }

  /** Set while the app is told to end, by `workstation desktop close` or the computer: nobody may be there to ask. */
  static mustEnd = false;
  /** What the owner is doing to the page, when it is not the app that opens another in its place. */
  #leaving: "close" | "reload" | undefined;
  #asking = false;
  /** They said to leave: the page asks once more as it goes, and is not listened to. */
  #isAnswered = false;
  onStay: () => void = () => {};

  async #askToLeave(how: "close" | "reload"): Promise<void> {
    if (this.#asking) return;
    this.#asking = true;
    const { response } = await dialog.showMessageBox(this.window, {
      type: "question",
      message: "Leave without sending your files?",
      detail:
        "You attached files to a message and did not send it. The files will be lost. The text is kept.",
      buttons: ["Stay", "Leave"],
      ...{ defaultId: 0, cancelId: 0, noLink: true },
    });
    this.#asking = false;
    if (this.window.isDestroyed()) return;
    if (response === 0) return this.onStay();
    this.#isAnswered = true;
    if (how === "reload") this.contents.reload();
    else this.window.close();
  }

  #keepPlace(): void {
    keep({
      window: {
        ...this.window.getNormalBounds(),
        maximized: this.window.isMaximized(),
      },
    });
  }

  /** Whether the first screen shows, or is on its way. */
  #onScreen = false;
  /**
   * Whether it starts Core when that does not run: the owner just opened the app. Not once its page was there: then
   * they stopped Core, and it stays so.
   */
  #startsCore = true;
  /** When the page was last opened. */
  #openedAt = 0;

  get screen(): Screen {
    return this.#screen;
  }

  /** Whether what a page asks comes from this window's own page, and not from a frame in it. */
  isFrom(event: Electron.IpcMainInvokeEvent, screen: boolean): boolean {
    const { sender, senderFrame } = event;
    if (sender !== this.contents || senderFrame === null) return false;
    if (senderFrame !== sender.mainFrame) return false;
    return screen
      ? senderFrame.url.startsWith(SCREEN)
      : new URL(senderFrame.url).origin === this.#page.origin;
  }

  #show(screen: Screen): void {
    if (this.window.isDestroyed()) return;
    const { title, busy, problem } = screen;
    if (
      title !== this.#screen.title ||
      busy?.text !== this.#screen.busy?.text ||
      problem !== this.#screen.problem
    )
      log.add(
        `screen: ${[title, busy?.text, problem].filter(Boolean).join(", ")}`,
      );
    this.#screen = screen;
    const page = this.contents;
    // While it still loads, it asks for the screen itself once it is there.
    if (this.#onScreen) page.send(CHANNELS.screen, screen);
    else page.loadURL(SCREEN).catch(() => {});
    this.#onScreen = true;
  }

  /** The page is there no more: says so, and goes back to it by itself when Core does. */
  async #lost(problem: unknown): Promise<void> {
    if (this.window.isDestroyed()) return;
    this.#route = this.#page.route() ?? this.#route;
    // Core runs and its page does not come: trying on by itself would never end.
    if (Date.now() - this.#openedAt < 5000) {
      const now = await status().catch(() => undefined);
      if (now === undefined || !isBetween(now))
        return this.#show(failed(notOpened, problem));
    }
    await this.look(problem);
    const back = await this.#page.returned(
      () => this.window.isDestroyed() || this.#busy || !this.#onScreen,
    );
    if (back) await this.look();
  }

  /** Looks how Workstation is and shows its page, or what is the matter. */
  async look(problem?: unknown): Promise<void> {
    if (!(await this.#mustStart(problem))) return;
    this.#startsCore = false;
    this.#show(during(stopped, { step: "start" }));
    await this.do("start");
  }

  /** Waits, with a screen that says so, while an update has Core stopped; how Workstation is after that. */
  async #afterUpdate(first: Status): Promise<Status> {
    let now = first;
    this.#show(updating);
    const since = Date.now();
    let backAt: number | undefined;
    while (
      now.updating === true &&
      !this.window.isDestroyed() &&
      Date.now() - since < UPDATES_WITHIN_MS
    ) {
      // A new version that does not run well is stopped again.
      backAt = now.core.running ? (backAt ?? Date.now()) : undefined;
      if (backAt !== undefined && Date.now() - backAt > ENDS_WITHIN_MS) break;
      await new Promise((done) => setTimeout(done, 1000));
      // It may not answer in the moment that its version changes.
      now = await status().catch(() => now);
    }
    return now;
  }

  /** Does that; whether Core is to be started first. */
  async #mustStart(problem: unknown): Promise<boolean> {
    if (this.#busy) return false;
    this.#busy = true;
    const size = corePackage()?.size;
    try {
      if (!isInstalled()) {
        // Said before anything is downloaded.
        const help = size === undefined ? undefined : await fenceProblem();
        this.#show(help === undefined ? missing(size) : unfenced(help));
        return false;
      }
      let now: Status = await status();
      if (isBetween(now)) {
        now = await this.#afterUpdate(now);
        if (this.window.isDestroyed()) return false;
        // The new app opens the page itself: one change, not two.
        if (now.core.running && this.onUpdated()) return false;
      }
      const screen = screenOf(now, partIn(FOLDER)?.protocol ?? 0, size);
      if (screen !== undefined) {
        if (screen === stopped && this.#startsCore) return true;
        this.#show(screen);
        return false;
      }
      this.#startsCore = false;
      const origin = now.core.url;
      if (origin === undefined) throw new Error("Workstation has no address.");
      const route = this.#route;
      this.#route = undefined;
      this.#onScreen = false;
      this.#openedAt = Date.now();
      log.add("opens the page of Core");
      await this.#page.open(new URL(origin).origin, route);
    } catch (error) {
      this.#show(failed(notOpened, problem ?? error));
    } finally {
      this.#busy = false;
    }
    return false;
  }

  /** What the button of the first screen does. */
  async do(deed: ScreenDeed): Promise<void> {
    if (deed === "look") return this.look();
    if (this.#busy) return;
    this.#busy = true;
    const from = this.#screen;
    const onStep = (step: Step) => this.#show(during(from, step));
    let ended = false;
    try {
      if (deed === "install") {
        const what = corePackage();
        if (what === undefined) return;
        const help = await fenceProblem();
        if (help !== undefined) return this.#show(unfenced(help));
        onStep({ step: "download", done: 0, total: what.size });
        await install(what, PRIVATE_TMP, onStep);
      } else {
        onStep({ step: "start" });
        await start(onStep);
      }
      ended = true;
    } catch (error) {
      this.#show(failed(from, error));
    } finally {
      this.#busy = false;
    }
    if (ended) await this.look();
    if (ended && deed === "install") this.onInstalled();
  }
  onInstalled: () => void = () => {};
  /** An update is over that it waited for. True when the app opens again for it. */
  onUpdated: () => boolean = () => false;

  /** Another start of the app, or a command, asked for this window. */
  come(route?: string): void {
    if (this.#onScreen && !this.#busy) {
      this.#startsCore = true;
      void this.look();
    }
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
    // Wayland lets no program take the focus unasked; a window that comes anew gets it.
    setTimeout(() => {
      if (this.window.isDestroyed() || this.window.isFocused()) return;
      this.window.hide();
      this.window.show();
    }, 300);
    if (route === undefined) return;
    if (this.#onScreen || this.#busy) this.#route = route;
    else this.#page.go(route);
  }

  route(): string | undefined {
    return this.#page.route() ?? this.#route;
  }
}
