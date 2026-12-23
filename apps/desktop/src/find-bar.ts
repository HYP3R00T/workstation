// Finds text in a window's page, with Chromium's own search. The bar is a view of the app over the page: in the page,
// the search would also find what is typed in the bar. It exists only while it is open, as it holds some 40 MB.
import { join } from "node:path";
import { type BaseWindow, type WebContents, WebContentsView } from "electron";
import { CHANNELS, type FindCount, type FindStep } from "./bridge.ts";
import { guardSession } from "./guard.ts";

const SIZE = { width: 340, height: 44 };
const FROM_EDGE = 12;

/** The page's own colours, whatever theme the owner made. A page that has none leaves the bar its own. */
const COLOURS = `(() => {
  const style = getComputedStyle(document.body);
  return { fill: style.backgroundColor, text: style.color };
})()`;
const isColour = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-z]+\([\d\s.,%/-]+\)$/.test(value) &&
  !value.includes("0, 0, 0, 0");

export class FindBar {
  readonly #window: BaseWindow;
  readonly #page: WebContents;
  /** How far down the page begins: under the bar of a preview. */
  readonly #top: number;
  readonly #own: string;
  #view: WebContentsView | undefined;

  constructor(window: BaseWindow, page: WebContents, top: number, own: string) {
    this.#window = window;
    this.#page = page;
    this.#top = top;
    this.#own = own;
    window.on("resize", () => this.#place());
    page.on("found-in-page", (_event, { activeMatchOrdinal, matches }) =>
      this.#count({ at: activeMatchOrdinal, all: matches }),
    );
    // Another page, not another place in this one.
    page.on("did-navigate", () => this.close());
    window.once("closed", () => this.#view?.webContents.close());
  }

  open(): void {
    if (this.#view !== undefined) {
      this.#begin();
      return;
    }
    const view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, "preload.js"),
        partition: "find",
        ...{ sandbox: true, contextIsolation: true, nodeIntegration: false },
        ...{ devTools: false, spellcheck: false },
      },
    });
    this.#view = view;
    view.setBackgroundColor("#00000000");
    const bar = view.webContents;
    guardSession(bar.session, () => undefined, this.#own, true);
    bar.on("will-navigate", (event) => event.preventDefault());
    bar.setWindowOpenHandler(() => ({ action: "deny" }));
    bar.ipc.on(CHANNELS.findLook, (_event, text: unknown, step: FindStep) => {
      if (typeof text === "string") this.#look(text.slice(0, 1000), step);
    });
    bar.ipc.on(CHANNELS.findClose, () => this.close());
    bar.once("did-finish-load", () => this.#begin());
    this.#place();
    this.#window.contentView.addChildView(view);
    bar.loadURL(`${this.#own}find.html`).catch(() => {});
  }

  /** Whether it is open, and so has the keys. */
  focus(): boolean {
    this.#view?.webContents.focus();
    return this.#view !== undefined;
  }

  close(): void {
    const view = this.#view;
    if (view === undefined) return;
    this.#view = undefined;
    this.#page.stopFindInPage("keepSelection");
    this.#window.contentView.removeChildView(view);
    view.webContents.close();
    this.#page.focus();
  }

  #begin(): void {
    const bar = this.#view?.webContents;
    if (bar === undefined) return;
    bar.focus();
    const say = (colours: Record<string, string>) => {
      if (!bar.isDestroyed()) bar.send(CHANNELS.findOpen, colours);
    };
    this.#page.executeJavaScript(COLOURS).then(
      ({ fill, text }) =>
        say(isColour(fill) && isColour(text) ? { fill, text } : {}),
      () => say({}),
    );
  }

  #look(text: string, step: FindStep): void {
    if (text === "") {
      this.#page.stopFindInPage("clearSelection");
      this.#count({ at: 0, all: 0 });
      return;
    }
    this.#page.findInPage(text, {
      forward: step !== "previous",
      findNext: step === "new",
    });
  }

  #count(count: FindCount): void {
    this.#view?.webContents.send(CHANNELS.findCount, count);
  }

  #place(): void {
    const [width = 0] = this.#window.getContentSize();
    const fits = Math.min(SIZE.width, width - 2 * FROM_EDGE);
    this.#view?.setBounds({
      x: width - fits - FROM_EDGE,
      y: this.#top + FROM_EDGE,
      width: fits,
      height: SIZE.height,
    });
  }
}
