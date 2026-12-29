// Answers what the app's pages ask for (bridge.ts), after looking who asks: the owner's page, or the first screen.
import type { AboutApp } from "@workstation/protocol";
import { ipcMain } from "electron";
import { CHANNELS, type ScreenDeed } from "../bridge.ts";
import { keep, log } from "../places.ts";
import { checkSpelling } from "./spelling.ts";
import type { CoreWindow } from "./window.ts";

export function answerPages(
  shown: () => CoreWindow | undefined,
  app: { about: () => AboutApp; startAgain: () => void },
): void {
  const own = <T>(does: (...args: unknown[]) => T) => {
    return (event: Electron.IpcMainInvokeEvent, ...args: unknown[]): T => {
      if (shown()?.isFrom(event, false) !== true)
        throw new Error("Only the owner's page may ask this.");
      return does(...args);
    };
  };
  ipcMain.handle(CHANNELS.about, own(app.about));
  ipcMain.handle(
    CHANNELS.accelerate,
    own((on) => {
      keep({ acceleration: on === true });
      return app.about();
    }),
  );
  ipcMain.handle(
    CHANNELS.spelling,
    own((on) => {
      const page = shown()?.contents;
      if (page !== undefined) checkSpelling(page.session, on === true);
    }),
  );
  ipcMain.handle(CHANNELS.again, own(app.startAgain));
  const asking = (event: Electron.IpcMainInvokeEvent) => {
    const window = shown();
    if (window?.isFrom(event, true) !== true)
      throw new Error("Only the first screen may ask.");
    return window;
  };
  ipcMain.handle(CHANNELS.screenNow, (event) => {
    const screen = asking(event).first.now;
    log.add(`the first screen is there: ${screen.title}`);
    return screen;
  });
  ipcMain.handle(CHANNELS.screenDo, (event, deed: ScreenDeed) => {
    void asking(event).opening.do(deed);
  });
}
