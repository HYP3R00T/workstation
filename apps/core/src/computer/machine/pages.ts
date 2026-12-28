// The pages agents have open, one for each conversation, each in a browser of its own (chromium.ts). A page stays open
// between calls and turns, so that the person can look at it and point at things, and closes after quiet minutes.

import { setTimeout as delay } from "node:timers/promises";
import type {
  PageAct,
  PageEvent,
  PagePart,
  PagePoint,
  PageState,
} from "@workstation/protocol";
import { sandboxOf } from "../../safety/fence/sandbox.ts";
import {
  type OpenPage,
  onPage,
  openPage,
  type Page,
  type WindowSize,
} from "./chromium.ts";
import { pictureOf, pointedAt } from "./page-pick.ts";
import { take } from "./page-steps.ts";

/** Between two pictures for whoever watches. */
const FRAME_MS = 80;
const MOST_PICKS = 10;

export const SIZES = {
  desktop: { width: 1280, height: 900 },
  tablet: { width: 820, height: 1100, phone: true },
  phone: { width: 390, height: 844, phone: true },
} satisfies Record<string, WindowSize>;
export type SizeName = keyof typeof SIZES;

const CALL_MS = 60_000;
const QUIET_MS = 10 * 60_000;
/** The same while memory is short (safety/fence/room.ts). */
const SHORT_QUIET_MS = 60_000;
/** Browsers open at once, over all conversations: each may use 1.5 GB. */
const MOST_OPEN = 2;

type Session = {
  open: Promise<OpenPage>;
  /** The limits its browser was started with, which hold it to its end. */
  held: string;
  /** Calls working on it now, one after another. */
  turn: Promise<unknown>;
  working: number;
  quiet: NodeJS.Timeout | undefined;
  usedAt: number;
  size: SizeName;
  /** The lines the agent was told last, to say what changed. */
  told?: { address: string; lines: string[] };
};

/** What a project's sandbox holds a browser to; a page opened under other limits is not for its agents. */
const limitsOf = (folder: string | undefined): string => {
  const { scratch, sites, read } = sandboxOf(folder) ?? {};
  return JSON.stringify([scratch, sites, read]);
};

type Watcher = (event: PageEvent) => void;

const CLOSED: PageState = {
  open: false,
  url: "",
  title: "",
  size: "desktop",
  ...SIZES.desktop,
};

/** The address the person typed: a site on this computer needs no `http://`. */
export function webAddress(typed: string): string {
  const text = typed.trim();
  const local = /^(localhost|127\.|\[::1\]|[\w-]+\.localhost)/i.test(text);
  const url = URL.parse(
    /^https?:\/\//i.test(text) ? text : `${local ? "http" : "https"}://${text}`,
  );
  if (
    url === null ||
    /\s/.test(text) ||
    /^(?!https?:)[a-z][\w+.-]*:\/\//i.test(text)
  )
    throw new Error("Give a web address, such as localhost:3000.");
  return url.href;
}

export class Pages {
  readonly #open = new Map<number, Session>();
  readonly #watchers = new Map<number, Set<Watcher>>();
  /** How the things the person pointed at looked then, by conversation and path. */
  readonly #picks = new Map<number, Map<string, string>>();

  /** Memory is short: closes those that nobody uses or watches. */
  tidy(): void {
    for (const [id, session] of this.#open)
      if (
        session.working === 0 &&
        !this.#watchers.has(id) &&
        Date.now() - session.usedAt >= SHORT_QUIET_MS
      )
        void this.close(id);
  }

  has(id: number, folder?: string): boolean {
    return this.#open.get(id)?.held === limitsOf(folder);
  }

  /** Its page, opened anew when the limits of the work are others than it was opened with. */
  async #session(id: number, folder: string | undefined): Promise<Session> {
    if (!this.has(id, folder)) await this.close(id);
    return this.#open.get(id) ?? (await this.#start(id, folder));
  }

  /**
   * Does `work` on the conversation's page, opening one when there is none. A page that ran out of its time or memory,
   * or was stopped, is closed; the next call starts afresh.
   */
  async use<T>(
    id: number,
    signal: AbortSignal | undefined,
    work: (page: Page, session: Pick<Session, "size" | "told">) => Promise<T>,
    /** Where the conversation works, for its project's sandbox. */
    folder?: string,
  ): Promise<T> {
    const session = await this.#session(id, folder);
    session.working += 1;
    const run = session.turn.then(async () => {
      const open = await session.open;
      return onPage(open, { timeoutMs: CALL_MS, signal }, (page) =>
        work(page, session),
      );
    });
    session.turn = run.catch(() => {});
    try {
      return await run;
    } catch (error) {
      if (this.#open.get(id) === session) await this.close(id);
      throw error;
    } finally {
      session.working -= 1;
      session.usedAt = Date.now();
      if (this.#open.get(id) === session) {
        this.#rest(id, session);
      }
    }
  }

  /** Closes it later, when nobody uses or watches it until then. */
  #rest(id: number, session: Session): void {
    clearTimeout(session.quiet);
    session.quiet = setTimeout(() => {
      if (session.working > 0 || this.#watchers.has(id))
        this.#rest(id, session);
      else void this.close(id);
    }, QUIET_MS);
    session.quiet.unref();
  }

  async #start(id: number, folder?: string): Promise<Session> {
    if (this.#open.size >= MOST_OPEN) {
      const [idle] = [...this.#open]
        .filter(
          ([id, session]) => session.working === 0 && !this.#watchers.has(id),
        )
        .sort(([, a], [, b]) => a.usedAt - b.usedAt);
      if (idle === undefined)
        throw new Error(
          "Other conversations have the browsers in use. Try again in a minute, or read the page with web_fetch.",
        );
      await this.close(idle[0]);
    }
    const session: Session = {
      open: openPage({ ...SIZES.desktop, folder }),
      held: limitsOf(folder),
      turn: Promise.resolve(),
      working: 0,
      quiet: undefined,
      usedAt: Date.now(),
      size: "desktop",
    };
    this.#open.set(id, session);
    if (this.#watchers.has(id)) void this.#show(id, session);
    return session;
  }

  async close(id: number): Promise<void> {
    const session = this.#open.get(id);
    if (session === undefined) return;
    this.#open.delete(id);
    clearTimeout(session.quiet);
    this.#tell(id, { type: "state", state: CLOSED });
    await session.open.then((open) => open.close()).catch(() => {});
  }

  #tell(id: number, event: PageEvent): void {
    for (const watcher of this.#watchers.get(id) ?? []) watcher(event);
  }

  /** Tells `watcher` of the page as it is and changes, until the returned function is called. */
  watch(id: number, watcher: Watcher): () => void {
    const watchers = this.#watchers.get(id) ?? new Set();
    this.#watchers.set(id, watchers.add(watcher));
    const session = this.#open.get(id);
    if (session === undefined) watcher({ type: "state", state: CLOSED });
    else void this.#show(id, session);
    return () => {
      watchers.delete(watcher);
      if (watchers.size > 0) return;
      this.#watchers.delete(id);
      const left = this.#open.get(id);
      if (left === undefined) return;
      void left.open
        .then(({ page }) => {
          page.listen = undefined;
          return page.send("Page.stopScreencast");
        })
        .catch(() => {});
    };
  }

  /** Sends the page to those who watch, from now on. */
  async #show(id: number, session: Session): Promise<void> {
    try {
      const { page } = await session.open;
      page.listen = (method, params) => {
        if (method === "Page.screencastFrame") {
          this.#tell(id, { type: "frame", data: params.data as string });
          // The next picture comes when this one is taken in.
          void delay(FRAME_MS)
            .then(() =>
              page.send("Page.screencastFrameAck", {
                sessionId: params.sessionId,
              }),
            )
            .catch(() => {});
        }
        if (
          method === "Page.loadEventFired" ||
          method === "Page.frameNavigated" ||
          method === "Page.navigatedWithinDocument"
        )
          void this.#state(id, session).catch(() => {});
      };
      await this.#state(id, session);
      await page.send("Page.stopScreencast");
      await page.send("Page.startScreencast", {
        format: "jpeg",
        quality: 75,
        maxWidth: 1280,
        maxHeight: 1100,
      });
    } catch {
      // It closed meanwhile, which the watchers are told of.
    }
  }

  async #state(id: number, session: Session): Promise<void> {
    const { page } = await session.open;
    const { url, title } = await page.apart<{ url: string; title: string }>(
      "({ url: location.href, title: document.title })",
    );
    const { width, height } = SIZES[session.size];
    this.#tell(id, {
      type: "state",
      state: {
        open: true,
        url: url === "about:blank" ? "" : url,
        title,
        size: session.size,
        width,
        height,
      },
    });
  }

  async resize(id: number, size: SizeName): Promise<void> {
    const session = this.#open.get(id);
    if (session === undefined || session.size === size) return;
    session.size = size;
    const { page } = await session.open;
    await page.size(SIZES[size]);
    if (this.#watchers.has(id)) await this.#show(id, session);
  }

  /** Does what the person does with the page, also while the agent works on it. */
  async act(id: number, act: PageAct, folder?: string): Promise<void> {
    if (act.do === "close") return this.close(id);
    if (act.do === "open") {
      const url = webAddress(act.url);
      const session = await this.#session(id, folder);
      this.#rest(id, session);
      const { page } = await session.open;
      return page.open(url);
    }
    const session = this.#open.get(id);
    if (session === undefined) throw new Error("No page is open.");
    this.#rest(id, session);
    const { page } = await session.open;
    switch (act.do) {
      case "size":
        return this.resize(id, act.size);
      case "back":
      case "forward":
        return page.apart(`history.${act.do}()`);
      case "reload":
        return page.send("Page.reload");
      case "press":
        return page.click(act.x, act.y);
      case "scroll":
        return page.send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: act.x,
          y: act.y,
          deltaX: 0,
          deltaY: act.by,
        });
      case "type":
        return page.send("Input.insertText", { text: act.text });
      case "key": {
        const why = await take(page, { press: act.key });
        if (why !== undefined) throw new Error(why);
      }
    }
  }

  /** What stands where the person points; when they pick it, all an agent needs to know of it and how it looks. */
  async point(
    id: number,
    at: PagePoint,
  ): Promise<{ part: PagePart; picture?: string } | undefined> {
    const session = this.#open.get(id);
    if (session === undefined) throw new Error("No page is open.");
    const { page } = await session.open;
    const found = await pointedAt(page, at);
    if (found === undefined) return undefined;
    const { label, box, path, lines } = found;
    if (at.keep !== true) return { part: { label, box } };
    const picture = await pictureOf(page, box);
    if (path !== undefined) {
      const picks = this.#picks.get(id) ?? new Map<string, string>();
      this.#picks.set(id, picks.set(path, picture));
      const [oldest] = picks.keys();
      if (picks.size > MOST_PICKS && oldest !== undefined) picks.delete(oldest);
    }
    return { part: { label, box, detail: lines.join("\n") }, picture };
  }

  /** How the thing at that path looked when the person pointed at it. */
  before(id: number, path: string): string | undefined {
    return this.#picks.get(id)?.get(path);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.#open.keys()].map((id) => this.close(id)));
  }
}
