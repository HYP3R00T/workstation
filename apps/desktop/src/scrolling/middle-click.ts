// Scrolling with the middle mouse button: click it, move the mouse, click again. Chromium has it on Windows only, as on
// Linux that button pastes the selected text. Here it does both: it pastes in a text field and scrolls everywhere else.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

/** Turns it on for every window; before the app is ready. */
export function scrollWithMiddleClick(): void {
  // Beside this one once it is bundled.
  const inEachFrame = readFileSync(join(__dirname, "in-each-frame.js"), "utf8");
  app.commandLine.appendSwitch(
    "enable-blink-features",
    "MiddleClickAutoscroll",
  );
  app.on("web-contents-created", (_event, page) => {
    page.on("frame-created", (_event, { frame }) => {
      frame?.on("dom-ready", () => {
        // A frame that is gone by now needs it no more.
        frame.executeJavaScript(inEachFrame).catch(() => {});
      });
    });
  });
}
