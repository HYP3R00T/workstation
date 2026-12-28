// The desktop app of Workstation Dev (install/dev/window.ts), for the tasks dev:desktop and dev:stop: opens it and stays until its
// last window closes, or closes it.
import { fileURLToPath } from "node:url";
import { openDev } from "../install/dev/places.ts";
import { closeWindow, openWindow } from "../install/dev/window.ts";

const TREE = fileURLToPath(new URL("../../../../", import.meta.url));

try {
  if (process.argv[2] === "close") await closeWindow();
  else {
    await openDev();
    process.exitCode = await openWindow(TREE);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
