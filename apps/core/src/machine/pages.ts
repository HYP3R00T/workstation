// The pages agents have open, one for each conversation, each in a browser of its own (chromium.ts). A page stays open
// between calls and turns, so that the person can look at it and point at things, and closes after quiet minutes.
import {
  type OpenPage,
  onPage,
  openPage,
  type Page,
  type WindowSize,
} from "./chromium.ts";

export const SIZES = {
  desktop: { width: 1280, height: 900 },
  tablet: { width: 820, height: 1100, phone: true },
  phone: { width: 390, height: 844, phone: true },
} satisfies Record<string, WindowSize>;
export type SizeName = keyof typeof SIZES;

const CALL_MS = 60_000;
const QUIET_MS = 10 * 60_000;
/** Browsers open at once, over all conversations: each may use 1.5 GB. */
const MOST_OPEN = 2;

type Session = {
  open: Promise<OpenPage>;
  /** Calls working on it now, one after another. */
  turn: Promise<unknown>;
  working: number;
  quiet: NodeJS.Timeout | undefined;
  usedAt: number;
  size: SizeName;
  /** The lines the agent was told last, to say what changed. */
  told?: { address: string; lines: string[] };
};

export class Pages {
  readonly #open = new Map<number, Session>();

  has(id: number): boolean {
    return this.#open.has(id);
  }

  /**
   * Does `work` on the conversation's page, opening one when there is none. A page that ran out of its time or memory,
   * or was stopped, is closed; the next call starts afresh.
   */
  async use<T>(
    id: number,
    signal: AbortSignal | undefined,
    work: (page: Page, session: Pick<Session, "size" | "told">) => Promise<T>,
  ): Promise<T> {
    const session = this.#open.get(id) ?? (await this.#start(id));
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
      clearTimeout(session.quiet);
      if (this.#open.get(id) === session) {
        session.quiet = setTimeout(() => void this.close(id), QUIET_MS);
        session.quiet.unref();
      }
    }
  }

  async #start(id: number): Promise<Session> {
    if (this.#open.size >= MOST_OPEN) {
      const [idle] = [...this.#open]
        .filter(([, session]) => session.working === 0)
        .sort(([, a], [, b]) => a.usedAt - b.usedAt);
      if (idle === undefined)
        throw new Error(
          "Other conversations have the browsers in use. Try again in a minute, or read the page with web_fetch.",
        );
      await this.close(idle[0]);
    }
    const session: Session = {
      open: openPage(SIZES.desktop),
      turn: Promise.resolve(),
      working: 0,
      quiet: undefined,
      usedAt: Date.now(),
      size: "desktop",
    };
    this.#open.set(id, session);
    return session;
  }

  async close(id: number): Promise<void> {
    const session = this.#open.get(id);
    if (session === undefined) return;
    this.#open.delete(id);
    clearTimeout(session.quiet);
    await session.open.then((open) => open.close()).catch(() => {});
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.#open.keys()].map((id) => this.close(id)));
  }
}
