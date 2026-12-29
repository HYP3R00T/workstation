// Shows a folder or file in the computer's own file manager: xdg-open on Linux, `open` on macOS, Explorer on Windows.
// Core runs beside the owner's desktop, so it can do what a browser cannot. Callers pass only paths they have checked;
// nothing here decides what may be opened. Without a desktop (a server, an SSH session) there is no opener.
import { execFile } from "node:child_process";
import { systemProgram } from "../../base/shared/system-programs.ts";

/** Opens a path in the file manager; resolves once the opener has been started. */
export type PathOpener = {
  readonly name: string;
  open(path: string): Promise<void>;
};

function start(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { timeout: 10_000 }, (error) => {
      // Explorer exits 1 even when it opened the folder.
      if (error !== null && command !== "explorer.exe") reject(error);
      else resolve();
    });
    child.unref();
  });
}

/** The opener this machine has, or undefined when there is no desktop to open on. */
export function findPathOpener(): PathOpener | undefined {
  if (process.platform === "darwin")
    return { name: "open", open: (path) => start("open", [path]) };
  if (process.platform === "win32")
    return { name: "explorer", open: (path) => start("explorer.exe", [path]) };
  if (
    process.env.DISPLAY === undefined &&
    process.env.WAYLAND_DISPLAY === undefined
  )
    return undefined;
  const opener = systemProgram("xdg-open");
  return opener === undefined
    ? undefined
    : { name: "xdg-open", open: (path) => start(opener, [path]) };
}
