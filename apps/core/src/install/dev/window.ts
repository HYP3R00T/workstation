// The desktop app of Workstation Dev: made from the code of the checkout, with a name, an icon and a folder of its own, so
// that it opens beside the installed one. It runs inside the fence like the rest of Dev, with two ways out: the screen,
// and links, which this program opens in the owner's browser for it.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  globSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { Socket } from "node:net";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import {
  needSystemProgram,
  systemProgram,
} from "../../base/shared/system-programs.ts";
import { appAt, type Part, readJson } from "../../base/storage/app.ts";
import { scoped } from "../../computer/machine/memory-limit.ts";
import {
  closeDesktop,
  installedDesktop,
  runningDesktop,
} from "../lifecycle/desktop.ts";
import { environment, home, inside, KEPT } from "./places.ts";

/** The most memory the app may take. */
const MEMORY = "1500M";
const { desktop } = appAt(home.app);
/** Which code the app was made from. */
const MADE = join(desktop.root, "made-from.json");
/** The app asks with a line in this pipe for a link to be opened. */
const LINKS = join(KEPT, "links");
/** Comes before the system's `xdg-open`, which inside the fence reaches no browser. */
const PROGRAMS = join(home.app, "programs");

function writeProgram(path: string, script: string): void {
  mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o700 });
}

/** A sum of all the app is made from. */
function codeOf(tree: string): string {
  const sum = createHash("sha256");
  for (const name of globSync(
    [
      "apps/desktop/{assets,scripts,src}/**/*.*",
      "apps/desktop/package.json",
      "packages/protocol/src/**/*.ts",
    ],
    { cwd: tree },
  ).sort())
    sum.update(`${name}\0`).update(readFileSync(join(tree, name)));
  return sum.digest("hex");
}

/** Makes the app anew when its code changed. */
async function make(tree: string): Promise<void> {
  // It asks the checkout that Dev runs, which can be another one by now.
  writeProgram(
    join(home.app, "current", "bin", "workstation"),
    `exec '${process.execPath}' '${join(tree, "apps/core/src/install/dev/command.ts")}' "$@"`,
  );
  writeProgram(join(PROGRAMS, "xdg-open"), `printf '%s\\n' "$1" > '${LINKS}'`);
  const code = codeOf(tree);
  if (
    installedDesktop(home) !== undefined &&
    readJson<{ code: string }>(MADE)?.code === code
  )
    return;
  console.log(
    "Making the desktop app, as its code changed. This takes a few seconds, and longer when Electron must be downloaded first.",
  );
  const to = join(desktop.root, "new");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true, mode: 0o700 });
  const [program, args] = inside(
    process.execPath,
    ["apps/desktop/scripts/pack.ts", "--dev", "--to", to],
    // Electron itself is put among the packages of the checkout, the first time.
    ["--bind", join(tree, "node_modules"), join(tree, "node_modules")],
  );
  // Not execFileSync: its error repeats the whole command line, which is long.
  const { status } = spawnSync(program, args, {
    cwd: tree,
    stdio: ["ignore", "ignore", "inherit"],
    env: environment(),
  });
  if (status !== 0) throw new Error("The desktop app could not be made.");
  const made = join(to, `workstation-desktop-${process.arch}`);
  const version = readJson<Part>(join(made, "part.json"))?.version;
  if (version === undefined) throw new Error("The desktop app was not made.");
  await closeDesktop(home);
  rmSync(desktop.versions, { recursive: true, force: true });
  mkdirSync(desktop.versions, { recursive: true, mode: 0o700 });
  renameSync(made, join(desktop.versions, version));
  rmSync(to, { recursive: true });
  rmSync(desktop.current, { force: true });
  symlinkSync(join("versions", version), desktop.current);
  writeFileSync(MADE, `${JSON.stringify({ code })}\n`);
}

const isOpen = (): boolean => runningDesktop(home) !== undefined;
export const closeWindow = (): Promise<boolean> => closeDesktop(home);

/** The address to open for a line in the pipe. What asks is code in development: a web or mail address, or nothing. */
export function linkIn(line: string): string | undefined {
  if (line.length > 8192 || !URL.canParse(line)) return undefined;
  const { protocol, href } = new URL(line);
  return /^(https?|mailto):$/.test(protocol) ? href : undefined;
}

/** Opens a link in the owner's browser. */
function openLink(line: string): void {
  const link = linkIn(line);
  const program = systemProgram("xdg-open");
  if (link === undefined || program === undefined) return;
  // A browser that starts by this is not Dev's: it neither ends with the window nor counts to its memory.
  const [first, before] = scoped(program, undefined);
  spawn(first, [...before, link], { detached: true, stdio: "ignore" })
    .once("error", (error) => console.error(error.message))
    .unref();
}

/**
 * Runs the app until its last window closes, made anew first when its code changed, and gives how it ended. A second one
 * hands over to the first and ends at once.
 */
export async function openWindow(tree: string): Promise<number> {
  if (process.env.WAYLAND_DISPLAY === undefined)
    throw new Error("The desktop app of Dev needs a Wayland desktop.");
  await make(tree);
  const part = installedDesktop(home);
  const { WAYLAND_DISPLAY = "", XDG_RUNTIME_DIR = "" } = process.env;
  if (part === undefined) throw new Error("The desktop app was not made.");
  let links: Socket | undefined;
  if (!isOpen()) {
    mkdirSync(KEPT, { recursive: true, mode: 0o700 });
    rmSync(LINKS, { force: true });
    execFileSync(needSystemProgram("mkfifo"), ["-m", "600", LINKS]);
    // For writing too, so it does not end when the app has written one. Without waiting in it, or this could not end.
    const fd = openSync(LINKS, constants.O_RDWR | constants.O_NONBLOCK);
    links = new Socket({ fd });
    createInterface({ input: links }).on("line", openLink);
  }
  const screen = join(XDG_RUNTIME_DIR, WAYLAND_DISPLAY);
  const [fence, line] = inside(
    join(part.folder, part.program),
    ["--open"],
    [
      ...["--bind", screen, screen],
      ...["--setenv", "WAYLAND_DISPLAY", WAYLAND_DISPLAY],
    ],
  );
  const [program, before] = scoped(fence, MEMORY);
  console.log(
    links === undefined
      ? "The desktop app is open already: showing its window."
      : "Opening the desktop app. This command stays until you close its window.",
  );
  const app = spawn(program, [...before, ...line], {
    cwd: part.folder,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...environment(),
      PATH: [PROGRAMS, process.env.PATH].join(delimiter),
    },
  });
  await new Promise<void>((done, fail) => {
    app.once("error", fail);
    app.once("exit", () => done());
  });
  if (links !== undefined) {
    links.destroy();
    rmSync(LINKS, { force: true });
  }
  return app.exitCode ?? 1;
}
