// The desktop app: a window on the page Core serves. It holds nothing of Workstation itself: the page, its version and
// all data are Core's, which works on when the app is closed. What it goes by is docs/designs/parts.md.
//
//   arguments.ts  what it may be started with
//   places.ts     where it keeps what, and its own version
//   command.ts    finds, starts and signs in to Core, through the command `workstation`
//   install.ts    puts Workstation on a computer that has none
//   window.ts     a window: Core's page (core-page.ts) or the first screen (screens.ts, screen/)
//   find-bar.ts   finds text in the page (its bar is in find/)
//   spelling.ts   checks spelling, when the owner wants it
//   guard.ts      holds a page to what it may reach (reach.ts)
import { watch } from "node:fs";
import type { AboutApp } from "@workstation/protocol";
import { app, ipcMain, Menu } from "electron";
import { type Place, placeFrom, placeOf, ROUTE } from "./arguments.ts";
import { CHANNELS, type ScreenDeed } from "./bridge.ts";
import { run, status } from "./command.ts";
import {
  COMMAND,
  FOLDER,
  INSTALLED,
  IS_INSTALLED,
  KEPT,
  keep,
  makePlaces,
  nextVersion,
  PRIVATE_TMP,
  partIn,
  sayEnded,
  sayRunning,
  settings,
  tidy,
} from "./places.ts";
import { checkSpelling } from "./spelling.ts";
import { CoreWindow } from "./window.ts";

const VERSION = partIn(FOLDER)?.version ?? "0";
const accelerated = settings().acceleration === true;

/** By address; the owner's own Workstation has none. */
const windows = new Map<string | undefined, CoreWindow>();
const owners = () => windows.get(undefined);

function open(place: Place): void {
  const there = windows.get(place.address);
  if (there !== undefined) {
    there.come(place.route, place.entry);
    return;
  }
  const made = new CoreWindow(place, open);
  windows.set(place.address, made);
  made.window.once("closed", () => {
    windows.delete(place.address);
    if (isQuitting) app.quit();
  });
  made.onStay = () => {
    again = undefined;
    isQuitting = false;
  };
  made.onInstalled = () => void settleIn();
}

/** Which of the addresses asked for is the owner's own Workstation, or no Workstation at all. */
async function openAsked(place: Place): Promise<void> {
  if (place.address === undefined) return open(place);
  const now = await status().catch(() => undefined);
  if ([now?.core.url, now?.web.url].includes(place.address))
    return open(place.route === undefined ? {} : { route: place.route });
  // One that is none, or has ended, says so in its window and loads nothing.
  open(place);
}

const about = (): AboutApp => {
  const next = nextVersion();
  return {
    version: VERSION,
    acceleration: {
      now: accelerated,
      next: settings().acceleration === true,
    },
    ...(IS_INSTALLED && next !== undefined && next.version !== VERSION
      ? { newer: next.version }
      : {}),
  };
};
const tellAbout = () => owners()?.contents.send(CHANNELS.aboutChanged, about());

/** Set by the owner's wish to open the app again, which the question about unsent files can still stop. */
let again: (() => void) | undefined;
/** Asked to quit, which the same question can hold up in one window. */
let isQuitting = false;

function startAgain(): void {
  const route = owners()?.route();
  again = () =>
    app.relaunch({
      execPath: nextVersion()?.program ?? process.execPath,
      args: [
        "--open",
        ...(route !== undefined && ROUTE.test(route)
          ? [`--route=${route}`]
          : []),
      ],
    });
  app.quit();
}

/** Opened from a download, it just installed Workstation: from now on the installed app is the one to use. */
async function settleIn(): Promise<void> {
  if (IS_INSTALLED) return;
  try {
    if ((await status()).desktop.available === undefined) return;
    await run(COMMAND, ["desktop", "install", "--yes"]);
    startAgain();
  } catch {
    // This one works as well.
  }
}

function answerPages(): void {
  const own = <T>(does: (...args: unknown[]) => T) => {
    return (event: Electron.IpcMainInvokeEvent, ...args: unknown[]): T => {
      if (owners()?.isFrom(event, false) !== true)
        throw new Error("Only the owner's page may ask this.");
      return does(...args);
    };
  };
  ipcMain.handle(CHANNELS.about, own(about));
  ipcMain.handle(
    CHANNELS.accelerate,
    own((on) => {
      keep({ acceleration: on === true });
      return about();
    }),
  );
  ipcMain.handle(
    CHANNELS.spelling,
    own((on) => {
      const page = owners()?.contents;
      if (page !== undefined) checkSpelling(page.session, on === true);
    }),
  );
  ipcMain.handle(CHANNELS.again, own(startAgain));
  const asking = (event: Electron.IpcMainInvokeEvent) => {
    const window = [...windows.values()].find((one) => one.isFrom(event, true));
    if (window === undefined) throw new Error("Only the first screen may ask.");
    return window;
  };
  ipcMain.handle(CHANNELS.screenNow, (event) => asking(event).screen);
  ipcMain.handle(CHANNELS.screenDo, (event, deed: ScreenDeed) => {
    void asking(event).do(deed);
  });
}

/** Tells the page when `workstation update` put a newer version there. */
function watchVersions(): void {
  if (!IS_INSTALLED) return;
  let wait: NodeJS.Timeout | undefined;
  watch(INSTALLED, (_kind, name) => {
    if (name !== "current") return;
    clearTimeout(wait);
    wait = setTimeout(tellAbout, 500);
  });
}

function begin(place: Place): void {
  makePlaces();
  app.setPath("userData", KEPT);
  if (!accelerated) app.disableHardwareAcceleration();
  // The folder is hidden from agents already; a keyring would ask for its password.
  app.commandLine.appendSwitch("password-store", "basic");
  // The socket on which a second start speaks to the first goes where agents cannot reach it.
  const before = process.env.TMPDIR;
  process.env.TMPDIR = PRIVATE_TMP;
  const isFirst = app.requestSingleInstanceLock(place);
  if (before === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = before;
  if (!isFirst) {
    app.exit(0);
    return;
  }
  tidy();
  // At once: `workstation desktop close` must find it, also while its first window is still being made.
  sayRunning(VERSION);
  app.on(
    "second-instance",
    (_event, _args, _folder, said) => void openAsked(placeOf(said)),
  );
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    isQuitting = true;
  });
  app.on("will-quit", () => {
    sayEnded();
    again?.();
  });
  Menu.setApplicationMenu(null);
  void app.whenReady().then(() => {
    // Not sooner: Chromium has a handler of its own for this, set while it starts.
    process.on("SIGTERM", () => {
      CoreWindow.mustEnd = true;
      app.quit();
    });
    answerPages();
    watchVersions();
    void openAsked(place);
  });
}

let place: Place | undefined;
try {
  place = placeFrom(process.argv.slice(1));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  // Before Chromium has read its own switches in full: nothing opens, no debugging port either.
  app.exit(2);
}
if (place !== undefined) begin(place);
