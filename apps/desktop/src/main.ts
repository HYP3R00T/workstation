// The desktop app: a window on the page Core serves. It holds nothing of Workstation itself: the page, its version and
// all data are Core's, which works on when the app is closed. What it goes by is docs/designs/parts.md.
//
//   arguments.ts  what it may be started with
//   places.ts     where it keeps what, and its own version
//   command.ts    finds, starts and signs in to Core, through the command `workstation`
//   install.ts    puts Workstation on a computer that has none
//   log.ts        what it did and what went wrong
//   window.ts     the window: Core's page (core-page.ts) or the first screen (screens.ts, screen/)
//   find-bar.ts   finds text in the page (its bar is in find/)
//   middle-click.ts scrolls with the middle mouse button
//   spelling.ts   checks spelling, when the owner wants it
//   guard.ts      holds a page to what it may reach (reach.ts)
import { watch } from "node:fs";
import type { AboutApp } from "@workstation/protocol";
import { app, ipcMain, Menu } from "electron";
import { type Place, placeFrom, placeOf, ROUTE } from "./arguments.ts";
import { CHANNELS, type ScreenDeed } from "./bridge.ts";
import { run, status } from "./command.ts";
import { scrollWithMiddleClick } from "./middle-click.ts";
import {
  COMMAND,
  FOLDER,
  INSTALLED,
  IS_INSTALLED,
  KEPT,
  keep,
  log,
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
const accelerated = settings().acceleration;

/** The window, while it is open. */
let shown: CoreWindow | undefined;

function open(place: Place): void {
  if (shown !== undefined) {
    shown.come(place.route);
    return;
  }
  const made = new CoreWindow(place);
  shown = made;
  made.window.once("closed", () => {
    shown = undefined;
    if (isQuitting) app.quit();
  });
  made.onStay = () => {
    again = undefined;
    isQuitting = false;
  };
  made.onInstalled = () => void settleIn();
  made.onUpdated = () => {
    if (newer() === undefined) return false;
    startAgain();
    return true;
  };
}

/** The other version of the app that opens next, if there is one. */
const newer = (): string | undefined => {
  const next = nextVersion()?.version;
  return IS_INSTALLED && next !== VERSION ? next : undefined;
};

const about = (): AboutApp => {
  const next = newer();
  return {
    version: VERSION,
    acceleration: {
      now: accelerated,
      next: settings().acceleration,
    },
    ...(next === undefined ? {} : { newer: next }),
  };
};
const tellAbout = () => shown?.contents.send(CHANNELS.aboutChanged, about());

/** Set by the owner's wish to open the app again, which the question about unsent files can still stop. */
let again: (() => void) | undefined;
/** Asked to quit, which the same question can hold up. */
let isQuitting = false;

function startAgain(): void {
  const route = shown?.route();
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
  } catch (error) {
    // This one works as well.
    log.add("the app was not installed", error);
  }
}

function answerPages(): void {
  const own = <T>(does: (...args: unknown[]) => T) => {
    return (event: Electron.IpcMainInvokeEvent, ...args: unknown[]): T => {
      if (shown?.isFrom(event, false) !== true)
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
      const page = shown?.contents;
      if (page !== undefined) checkSpelling(page.session, on === true);
    }),
  );
  ipcMain.handle(CHANNELS.again, own(startAgain));
  const asking = (event: Electron.IpcMainInvokeEvent) => {
    if (shown?.isFrom(event, true) !== true)
      throw new Error("Only the first screen may ask.");
    return shown;
  };
  ipcMain.handle(CHANNELS.screenNow, (event) => {
    const { screen } = asking(event);
    log.add(`the first screen is there: ${screen.title}`);
    return screen;
  });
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
  scrollWithMiddleClick();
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
  log.add(
    `started ${VERSION} on Electron ${process.versions.electron}, ${IS_INSTALLED ? "installed" : "from a download"}, ${process.env.XDG_SESSION_TYPE ?? "unknown"} session${accelerated ? "" : ", without the graphics card"}`,
  );
  process.on("uncaughtExceptionMonitor", (error) => log.add("failed", error));
  app.on("child-process-gone", (_event, { type, reason }) => {
    if (reason !== "clean-exit") log.add(`${type} process ended: ${reason}`);
  });
  tidy();
  // At once: `workstation desktop close` must find it, also while its first window is still being made.
  sayRunning(VERSION);
  app.on("second-instance", (_event, _args, _folder, said) =>
    open(placeOf(said)),
  );
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    isQuitting = true;
  });
  app.on("will-quit", () => {
    sayEnded();
    log.add("ended");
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
    open(place);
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
