// A window on one Workstation: the owner's, or another on this computer, such as a preview. It shows Core's page, or the
// first screen while there is none to show.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BaseWindow,
  BrowserWindow,
  dialog,
  ImageView,
  screen as monitors,
  nativeImage,
  nativeTheme,
  View,
  type WebContents,
  WebContentsView,
} from "electron";
import type { Place } from "./arguments.ts";
import { CHANNELS, type Screen, type ScreenDeed } from "./bridge.ts";
import { isInstalled, type Step, start, status } from "./command.ts";
import { CorePage } from "./core-page.ts";
import { FindBar } from "./find-bar.ts";
import { guardPage, guardPreview, guardSession, pinSession } from "./guard.ts";
import { type CorePackage, install } from "./install.ts";
import { bringKeys } from "./keys.ts";
import {
  FOLDER,
  keep,
  PRIVATE_TMP,
  partIn,
  readJson,
  settings,
} from "./places.ts";
import {
  crashed,
  during,
  failed,
  looking,
  missing,
  notOpened,
  previewEnded,
  screenOf,
  stopped,
} from "./screens.ts";

/** The app's own files: beside this one once it is bundled. */
const OWN = pathToFileURL(`${__dirname}/`).href;
const SCREEN = `${OWN}screen.html`;
const LABEL = { width: 72, height: 22 };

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
  readonly window: BaseWindow;
  readonly contents: WebContents;
  /** Undefined for the owner's own Workstation. */
  readonly address: string | undefined;
  readonly #page: CorePage;
  #screen: Screen = looking;
  #busy = false;
  #route: string | undefined;
  /** The path that signs in, once: for a preview that the owner's page opened. */
  #entry: string | undefined;
  /** A preview opens only once it can reach nothing else. */
  #pinned: Promise<void> = Promise.resolve();

  constructor(
    { route, address, entry }: Place,
    onPreview: (place: Place) => void,
  ) {
    this.#entry = entry;
    this.#linked = entry !== undefined;
    this.address = address;
    this.#route = route;
    const isOwners = address === undefined;
    const looks = {
      ...{ minWidth: 380, minHeight: 360 },
      icon: join(__dirname, "icon.png"),
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#18181a" : "#ffffff",
    };
    const webPreferences: Electron.WebPreferences = {
      preload: join(__dirname, "preload.js"),
      ...{ sandbox: true, contextIsolation: true, nodeIntegration: false },
      ...{ webviewTag: false, devTools: false, spellcheck: isOwners },
      autoplayPolicy: "document-user-activation-required",
    };
    if (isOwners) {
      const window = new BrowserWindow({
        ...{ ...placeBefore(), ...looks, webPreferences },
        title: app.getName(),
      });
      this.window = window;
      this.contents = window.webContents;
    } else {
      this.window = new BaseWindow({
        ...{ width: 1180, height: 800, ...looks },
        title: "Preview",
      });
      this.contents = this.#preview(address, webPreferences);
    }
    const page = this.contents;
    this.#page = new CorePage(
      page,
      address,
      (problem) => void this.#lost(problem),
    );
    const origin = () => this.#page.origin;
    guardSession(page.session, origin, OWN, !isOwners);
    if (isOwners) guardPage(page, origin, onPreview);
    else guardPreview(page, origin);
    if (address !== undefined) this.#pinned = pinSession(page.session, address);
    const top = isOwners ? 0 : LABEL.height;
    const find = new FindBar(this.window, page, top, OWN);
    this.window.on("focus", () => {
      if (!find.focus() && !isOwners) page.focus();
    });
    bringKeys(this.window, page, isOwners, top, {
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
      this.#onScreen = false;
      this.#show(crashed);
    });
    // The page asks to stay when files wait that were not sent. The owner decides, where it is they who leave; a
    // preview's page has no say.
    page.on("will-prevent-unload", (event) => {
      const how = this.#leaving;
      this.#leaving = undefined;
      if (how !== undefined && isOwners && !CoreWindow.mustEnd)
        void this.#askToLeave(how);
      else event.preventDefault();
    });
    this.window.on("close", () => {
      if (!this.#isAnswered) this.#leaving = "close";
    });
    if (isOwners && settings().window?.maximized) this.window.maximize();
    this.window.on("focus", () => {
      if (this.#onScreen && !this.#busy) void this.look();
    });
    if (isOwners) this.window.on("close", () => this.#keepPlace());
    this.#startsCore = isOwners;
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

  /**
   * The page of a preview, under a bar that says so. The bar is the app's and not the page's, so that no page can take
   * it away: in a preview, agents wrote the page.
   */
  #preview(
    address: string,
    webPreferences: Electron.WebPreferences,
  ): WebContents {
    const { host } = new URL(address);
    const view = new WebContentsView({
      // Storage of its own, in memory alone: what it knows of the owner's conversations goes with its window.
      webPreferences: { ...webPreferences, partition: `preview:${host}` },
    });
    const bar = new View();
    bar.setBackgroundColor("#b45309");
    const label = new ImageView();
    label.setImage(nativeImage.createFromPath(join(__dirname, "preview.png")));
    for (const part of [view, bar, label])
      this.window.contentView.addChildView(part);
    const place = () => {
      const [width = 0, height = 0] = this.window.getContentSize();
      const top = LABEL.height;
      bar.setBounds({ x: 0, y: 0, width, height: top });
      label.setBounds({
        ...{ x: Math.round((width - LABEL.width) / 2), y: 0 },
        ...LABEL,
      });
      view.setBounds({ x: 0, y: top, width, height: height - top });
    };
    place();
    this.window.on("resize", place);
    const page = view.webContents;
    this.window.once("closed", () => page.close());
    page.on("page-title-updated", (_event, title) =>
      this.window.setTitle(`Preview ${host}: ${title}`),
    );
    return page;
  }

  /** Whether it came by a link that signs in once, so that the command knows no way in. */
  readonly #linked: boolean;
  /** Whether the first screen shows, or is on its way. */
  #onScreen = false;
  /**
   * Whether it starts Core when that does not run: the owner just opened the app. Not once its page was there: then
   * they stopped Core, and it stays so.
   */
  #startsCore = false;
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
    if (Date.now() - this.#openedAt < 5000)
      return this.#show(failed(notOpened, problem));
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

  /** Does that; whether Core is to be started first. */
  async #mustStart(problem: unknown): Promise<boolean> {
    if (this.#busy) return false;
    this.#busy = true;
    const size = corePackage()?.size;
    try {
      await this.#pinned;
      if (this.#linked && this.address !== undefined) {
        const entry = this.#entry;
        this.#entry = undefined;
        const there = entry !== undefined || (await this.#page.lives());
        if (!there) {
          this.#show(previewEnded(this.address));
          return false;
        }
        if (entry === undefined && !this.#onScreen) return false;
        this.#onScreen = false;
        this.#openedAt = Date.now();
        this.#page.enter(this.address, entry ?? "/");
        return false;
      }
      if (!isInstalled()) {
        this.#show(missing(size));
        return false;
      }
      const now = await status();
      const screen =
        this.address === undefined
          ? screenOf(now, partIn(FOLDER)?.protocol ?? 0, size)
          : now.addresses.includes(this.address)
            ? undefined
            : previewEnded(this.address);
      if (screen !== undefined) {
        if (screen === stopped && this.#startsCore) return true;
        this.#show(screen);
        return false;
      }
      this.#startsCore = false;
      const origin = this.address ?? now.core.url;
      if (origin === undefined) throw new Error("Workstation has no address.");
      const route = this.#route;
      this.#route = undefined;
      this.#onScreen = false;
      this.#openedAt = Date.now();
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

  /** Another start of the app, or a command, asked for this window. */
  come(route?: string, entry?: string): void {
    if (entry !== undefined) {
      this.#entry = entry;
      void this.look();
    } else if (this.address === undefined && this.#onScreen && !this.#busy) {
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
    return this.#page.route();
  }
}
