// Herdr, a desktop app with terminals in spaces and tabs. It has one window and takes no folder when it starts, so Core
// asks that window through Herdr's own command line (`herdr-app ls`, `herdr-app do …`) for a space in the folder.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { RequestError } from "../../base/shared/errors.ts";

export const HERDR = "herdr-app";

/** How long a window that was closed may take to answer. */
const OPENING_MS = 15_000;
/** How long it may then have no spaces: it answers a moment before it has brought back those it had. */
const RESTORING_MS = 2000;

const execute = promisify(execFile);

type Space = { id: string; folder: string | null; machine: string | null };

/** Its answer; undefined when no window is open. */
async function ask(...args: string[]): Promise<unknown> {
  try {
    const { stdout } = await execute(HERDR, args, { timeout: 10_000 });
    return JSON.parse(stdout);
  } catch (error) {
    const { code, stdout } = error as { code?: unknown; stdout?: string };
    // 2: nothing listens at the window's socket. 1: the window refused, and says why as JSON.
    if (code === 2) return undefined;
    let reason = "it gave no answer that Workstation understands";
    try {
      reason = String(JSON.parse(stdout ?? "").error ?? reason);
    } catch {
      // Not JSON.
    }
    throw new RequestError(502, `Herdr could not open it: ${reason}.`);
  }
}

const spaces = async () =>
  ((await ask("ls")) as { spaces?: Space[] } | undefined)?.spaces;

async function show(
  folder: string,
  command: readonly string[] | undefined,
  openWindow: () => void,
): Promise<void> {
  let open = await spaces();
  // Opens the window, or brings the one there is to the front.
  openWindow();
  const until = Date.now() + OPENING_MS;
  while (open === undefined) {
    if (Date.now() > until)
      throw new RequestError(504, "Herdr's window did not open in time.");
    await wait(200);
    open = await spaces();
  }
  const restored = Date.now() + RESTORING_MS;
  while (open.length === 0 && Date.now() < restored) {
    await wait(100);
    open = (await spaces()) ?? open;
  }
  const real = await realpath(folder);
  const there = open.find(
    (space) =>
      space.machine === null &&
      (space.folder === folder || space.folder === real),
  );
  const run = command === undefined ? {} : { argv: command };
  const [name, args] =
    there === undefined
      ? ["space.new", { name: basename(folder) || folder, folder, ...run }]
      : command === undefined
        ? ["space.select", { id: there.id }]
        : ["tab.new", { space: there.id, folder, ...run }];
  if ((await ask("do", name, JSON.stringify(args))) === undefined)
    throw new RequestError(502, "Herdr's window was closed.");
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Shows the space that is in `folder`, or makes one; a `command` gets a new tab there. One at a time, so that a second
 * click finds the space the first one made.
 */
export function openInHerdr(
  folder: string,
  command: readonly string[] | undefined,
  openWindow: () => void,
): Promise<void> {
  const next = last.then(() => show(folder, command, openWindow));
  last = next.catch(() => undefined);
  return next;
}
