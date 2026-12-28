// Brings the window from "not there" to Core's page: looks how Workstation is, starts or installs it, waits for an
// update, and shows the first screen meanwhile. When the page is lost it does so again.
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import type { ScreenDeed } from "../bridge.ts";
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
import type { FirstScreen } from "../first-screen/first-screen.ts";
import {
  during,
  failed,
  isBetween,
  missing,
  notOpened,
  screenOf,
  stopped,
  unfenced,
  updating,
} from "../first-screen/screens.ts";
import { FOLDER, log, PRIVATE_TMP, partIn, readJson } from "../places.ts";

/** How long an update may keep Core away. After that the screen offers Start, as for any Core that is stopped. */
const UPDATES_WITHIN_MS = 15 * 60_000;
/** How long the end of an update is waited for once Core is back: only then the desktop app is new too. */
const ENDS_WITHIN_MS = 10_000;

const corePackage = () => readJson<CorePackage>(join(FOLDER, "core.json"));

export class Opening {
  readonly page: CorePage;
  readonly #window: BrowserWindow;
  readonly #first: FirstScreen;
  #busy = false;
  /** Where in the page to go once it is there. */
  #route: string | undefined;
  /**
   * Whether it starts Core when that does not run: the owner just opened the app. Not once its page was there: then
   * they stopped Core, and it stays so.
   */
  #startsCore = true;
  /** When the page was last opened. */
  #openedAt = 0;
  onInstalled: () => void = () => {};
  /** An update is over that it waited for. True when the app opens again for it. */
  onUpdated: () => boolean = () => false;

  constructor(window: BrowserWindow, first: FirstScreen, route?: string) {
    this.#window = window;
    this.#first = first;
    this.#route = route;
    this.page = new CorePage(
      window.webContents,
      (problem) => void this.#lost(problem),
    );
  }

  route(): string | undefined {
    return this.page.route() ?? this.#route;
  }

  /** The owner opened the app again: Core is started if it does not run. */
  again(): void {
    if (!this.#first.isShown || this.#busy) return;
    this.#startsCore = true;
    void this.look();
  }

  /** Looks again where the first screen waits for something to change. */
  check(): void {
    if (this.#first.isShown && !this.#busy) void this.look();
  }

  go(route: string): void {
    if (this.#first.isShown || this.#busy) this.#route = route;
    else this.page.go(route);
  }

  /** The page is there no more: says so, and goes back to it by itself when Core does. */
  async #lost(problem: unknown): Promise<void> {
    if (this.#window.isDestroyed()) return;
    this.#route = this.route();
    // Core runs and its page does not come: trying on by itself would never end.
    if (Date.now() - this.#openedAt < 5000) {
      const now = await status().catch(() => undefined);
      if (now === undefined || !isBetween(now))
        return this.#first.show(failed(notOpened, problem));
    }
    await this.look(problem);
    const back = await this.page.returned(
      () => this.#window.isDestroyed() || this.#busy || !this.#first.isShown,
    );
    if (back) await this.look();
  }

  /** Looks how Workstation is and shows its page, or what is the matter. */
  async look(problem?: unknown): Promise<void> {
    if (!(await this.#mustStart(problem))) return;
    this.#startsCore = false;
    this.#first.show(during(stopped, { step: "start" }));
    await this.do("start");
  }

  /** Waits, with a screen that says so, while an update has Core stopped; how Workstation is after that. */
  async #afterUpdate(first: Status): Promise<Status> {
    let now = first;
    this.#first.show(updating);
    const since = Date.now();
    let backAt: number | undefined;
    while (
      now.updating === true &&
      !this.#window.isDestroyed() &&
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
        this.#first.show(help === undefined ? missing(size) : unfenced(help));
        return false;
      }
      let now: Status = await status();
      if (isBetween(now)) {
        now = await this.#afterUpdate(now);
        if (this.#window.isDestroyed()) return false;
        // The new app opens the page itself: one change, not two.
        if (now.core.running && this.onUpdated()) return false;
      }
      const screen = screenOf(now, partIn(FOLDER)?.protocol ?? 0, size);
      if (screen !== undefined) {
        if (screen === stopped && this.#startsCore) return true;
        this.#first.show(screen);
        return false;
      }
      this.#startsCore = false;
      const origin = now.core.url;
      if (origin === undefined) throw new Error("Workstation has no address.");
      const route = this.#route;
      this.#route = undefined;
      this.#first.isShown = false;
      this.#openedAt = Date.now();
      log.add("opens the page of Core");
      await this.page.open(new URL(origin).origin, route);
    } catch (error) {
      this.#first.show(failed(notOpened, problem ?? error));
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
    const from = this.#first.now;
    const onStep = (step: Step) => this.#first.show(during(from, step));
    let ended = false;
    try {
      if (deed === "install") {
        const what = corePackage();
        if (what === undefined) return;
        const help = await fenceProblem();
        if (help !== undefined) return this.#first.show(unfenced(help));
        onStep({ step: "download", done: 0, total: what.size });
        await install(what, PRIVATE_TMP, onStep);
      } else {
        onStep({ step: "start" });
        await start(onStep);
      }
      ended = true;
    } catch (error) {
      this.#first.show(failed(from, error));
    } finally {
      this.#busy = false;
    }
    if (ended) await this.look();
    if (ended && deed === "install") this.onInstalled();
  }
}
