// What the app did and what went wrong, in `logs/desktop.log` of the machine folder, which agents cannot see. It names no
// page and nothing of what is on one: addresses lose all but their host, as a sign-in link is one.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** Past this it starts anew; the one from before is kept. */
const MOST_BYTES = 256 * 1024;
const MOST_LETTERS = 500;

/** Takes out what could be a secret. Pure, for the test. */
export const clean = (text: string): string =>
  text
    .replace(/\b(https?|wss?):\/\/[^\s"'<>]+/gi, (url) =>
      URL.canParse(url) ? new URL(url).origin : "[address]",
    )
    .replace(/#?\/login\?\S*/g, "[hidden]")
    .replace(
      /\b(\w*(?:token|code|key|secret|password|cookie)["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi,
      "$1[hidden]",
    )
    .replace(/[A-Za-z0-9_+=-]{32,}/g, "[hidden]")
    .replace(/\s*\n\s*/g, " | ")
    .slice(0, MOST_LETTERS);

export class Log {
  readonly #path: string;
  #size: number | undefined;

  constructor(path: string) {
    this.#path = path;
  }

  add(text: string, error?: unknown): void {
    const why =
      error === undefined
        ? ""
        : `: ${error instanceof Error ? error.message : String(error)}`;
    const line = `${new Date().toISOString()} ${process.pid} ${clean(text + why)}\n`;
    try {
      if (this.#size === undefined) {
        mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
        this.#size = statSync(this.#path, { throwIfNoEntry: false })?.size ?? 0;
      }
      if (this.#size > MOST_BYTES) {
        renameSync(this.#path, this.#path.replace(/\.log$/, ".1.log"));
        this.#size = 0;
      }
      appendFileSync(this.#path, line, { mode: 0o600 });
      this.#size += Buffer.byteLength(line);
    } catch {
      // A full disk, or an agent started it: the app works on without a log.
    }
  }
}
