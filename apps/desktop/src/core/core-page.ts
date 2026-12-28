// Shows a Workstation's page in a window's web contents: signs in, does so once more when Core says the sign-in is gone,
// and notices when Core is no longer there.
import { get } from "node:http";
import { PAGE_KEY_PATH, SESSION_COOKIE } from "@workstation/protocol/names";
import type { Session, WebContents } from "electron";
import { pageAt } from "../arguments.ts";
import { signInLink } from "./command.ts";

/** How long Core may be away before that is more than a restart. */
const GONE_AFTER_MS = 15_000;

/** Whether a Workstation answers at an address. */
const answers = (origin: string): Promise<boolean> =>
  new Promise((done) => {
    const { host, port } = new URL(origin);
    // By number: Node may not know the names that browsers find on this computer.
    const asked = get(
      { host: "127.0.0.1", port, headers: { host }, timeout: 3000 },
      (answer) => {
        answer.resume();
        done(true);
      },
    );
    asked.once("timeout", () => asked.destroy());
    asked.once("error", () => done(false));
  });

export class CorePage {
  origin: string | undefined;
  readonly #page: WebContents;
  readonly #onProblem: (problem: unknown) => void;
  /** Signed in again since Core last took the sign-in. A second time would go round in circles. */
  #tried = false;
  #signingIn = false;
  #gone: NodeJS.Timeout | undefined;

  constructor(page: WebContents, onProblem: (problem: unknown) => void) {
    this.#page = page;
    this.#onProblem = onProblem;
    this.#listen(page.session);
    page.on("did-fail-load", (_event, code, why, _url, isMainFrame) => {
      // -3: something else was opened meanwhile.
      if (isMainFrame && code !== -3) onProblem(new Error(why));
    });
  }

  async open(origin: string, route?: string): Promise<void> {
    this.origin = origin;
    const at = pageAt(origin, route);
    const cookies = await this.#page.session.cookies.get({ url: origin });
    if (cookies.some(({ name }) => name.startsWith(SESSION_COOKIE)))
      this.#load(at);
    else await this.#signIn(at);
  }

  /** Goes to a page of the app that is already open. */
  go(route: string): void {
    if (this.origin !== undefined) this.#load(pageAt(this.origin, route));
  }

  /** The route that is open now. */
  route(): string | undefined {
    const url = this.#page.getURL();
    if (!URL.canParse(url) || new URL(url).origin !== this.origin)
      return undefined;
    return new URL(url).hash.slice(1) || undefined;
  }

  #load(url: string): void {
    // What goes wrong is told by did-fail-load.
    this.#page.loadURL(url).catch(() => {});
  }

  async #signIn(at: string): Promise<void> {
    if (this.#signingIn || this.origin === undefined) return;
    this.#signingIn = true;
    try {
      const link = await signInLink(this.origin);
      this.#load(`${link}${new URL(at).hash}`);
    } finally {
      this.#signingIn = false;
    }
  }

  #listen(session: Session): void {
    session.webRequest.onCompleted(({ url, statusCode, method }) => {
      if (this.origin === undefined || !url.startsWith(`${this.origin}/api/`))
        return;
      this.#back();
      const { pathname } = new URL(url);
      if (statusCode < 300) {
        // The owner signed out: that holds until the window opens anew.
        this.#tried = method === "POST" && pathname === "/api/logout";
        return;
      }
      // 409 there: the sign-in is known and its page is not, as after a computer that lost power.
      const lost =
        statusCode === 401 ||
        (statusCode === 409 && pathname === PAGE_KEY_PATH);
      if (!lost || this.#tried) return;
      this.#tried = true;
      this.#signIn(this.#page.getURL()).catch(this.#onProblem);
    });
    session.webRequest.onErrorOccurred(({ url, error }) => {
      if (error !== "net::ERR_CONNECTION_REFUSED") return;
      if (this.origin === undefined || !url.startsWith(this.origin)) return;
      this.#gone ??= setTimeout(async () => {
        this.#gone = undefined;
        if (this.origin !== undefined && !(await answers(this.origin)))
          this.#onProblem(new Error("Workstation no longer answers."));
      }, GONE_AFTER_MS);
    });
  }

  #back(): void {
    clearTimeout(this.#gone);
    this.#gone = undefined;
  }

  /** Waits until Core answers again at the address it had; false when `stop` says to. */
  async returned(stop: () => boolean): Promise<boolean> {
    while (!stop()) {
      if (this.origin !== undefined && (await answers(this.origin)))
        return !stop();
      await new Promise((done) => setTimeout(done, 2000));
    }
    return false;
  }
}
