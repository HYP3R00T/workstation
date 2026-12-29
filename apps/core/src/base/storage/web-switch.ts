// Whether the page may be used in a browser. Off, Core works on with no page and refuses what browsers ask; the command
// still reaches it. Only the command switches it.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** In the part of the machine folder that no agent reaches. */
const file = (home: string) => join(home, "core", "web-off");

export const webIsOn = (home: string): boolean => !existsSync(file(home));

export function keepWeb(home: string, on: boolean): void {
  if (on) rmSync(file(home), { force: true });
  else {
    mkdirSync(dirname(file(home)), { recursive: true, mode: 0o700 });
    writeFileSync(file(home), "", { mode: 0o600 });
  }
}

/** What Core says when it was told to look at the switch again: `problem` is why the page could not open. */
export type WebAnswer = { on: boolean; problem?: string };
