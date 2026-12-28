// The desktop app as the command handles it: a part of its own beside Core's versions, which talks with Core like any
// other interface. What it must keep to is in docs/designs/parts.md. Core never needs it.
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import {
  type FenceHelp,
  helpText,
  windowHelp,
} from "@workstation/protocol/fence-help";
import { needSystemProgram } from "../../base/shared/system-programs.ts";
import {
  appAt,
  type Download,
  type Part,
  readJson,
  versionAt,
} from "../../base/storage/app.ts";
import { type Home, writePrivateFile } from "../../base/storage/home.ts";
import { within } from "../../safety/fence/guard.ts";
import { blockedHere } from "../../safety/fence/try.ts";
import { fetchFile, type Report } from "./fetch-file.ts";
import { allLeft, leftOf } from "./left.ts";
import { alive } from "./swap.ts";

const FORCE_AFTER_MS = 8000;

export type { Report };

const desktopOf = (home: Home) => appAt(home.app).desktop;
/** Written by the app while it runs. */
const runningFile = (home: Home) => join(desktopOf(home).root, "running.json");

/** The desktop app that is installed, if one is. */
export function installedDesktop(
  home: Home,
): (Part & { folder: string }) | undefined {
  try {
    const { versions, current } = desktopOf(home);
    const folder = join(versions, basename(readlinkSync(current)));
    const part = readJson<Part>(join(folder, "part.json"));
    return part && { ...part, folder };
  } catch {
    return undefined;
  }
}

/** The process of the desktop app, when it runs. Its note may be old, and the number another program's by now. */
export function runningDesktop(home: Home): number | undefined {
  const pid = readJson<{ pid: number }>(runningFile(home))?.pid;
  if (pid === undefined || !alive(pid)) return undefined;
  if (process.platform !== "linux") return pid;
  try {
    const program = readlinkSync(`/proc/${pid}/exe`);
    return within(program, realpathSync(desktopOf(home).root))
      ? pid
      : undefined;
  } catch {
    return undefined;
  }
}

/** The folder of the version that is open. */
function openFolder(home: Home): string | undefined {
  const version = readJson<{ version?: string }>(runningFile(home))?.version;
  return version === undefined || runningDesktop(home) === undefined
    ? undefined
    : join(desktopOf(home).versions, basename(version));
}

/** The system does not let the app open, and the owner can change that. */
export class NotOpened extends Error {
  readonly help: FenceHelp;
  constructor(help: FenceHelp) {
    super(helpText(help));
    this.help = help;
  }
}

/** Opens the app, or brings its window to the front: a second start of it hands over to the first. */
export async function openDesktop(home: Home, route?: string): Promise<void> {
  const part = installedDesktop(home);
  if (part === undefined) throw new Error("No desktop app found.");
  if (part.protocol !== PROTOCOL_VERSION)
    throw new Error(
      `The desktop app ${part.version} is ${part.protocol < PROTOCOL_VERSION ? "older" : "newer"} than Workstation. Run: workstation update`,
    );
  if (route !== undefined && !/^\/(?![/\\])/.test(route))
    throw new Error("A route begins with one /.");
  const program = realpathSync(join(part.folder, part.program));
  if (!within(program, realpathSync(part.folder)))
    throw new Error("The desktop app is not whole. Install it again.");
  const child = spawn(
    program,
    ["--open", ...(route === undefined ? [] : [`--route=${route}`])],
    {
      cwd: part.folder,
      env: { ...process.env, WORKSTATION_HOME: home.root },
      detached: true,
      stdio: "ignore",
    },
  );
  // Where the system lets it make no sandbox, Chromium ends it before any of its own code runs.
  let failed: string | undefined;
  child.once("error", (error) => {
    failed = error.message;
  });
  child.unref();
  for (let waited = 0; waited < 20_000; waited += 100) {
    await delay(100);
    if (runningDesktop(home) !== undefined) return;
    if (failed !== undefined || child.exitCode !== null) break;
    if (child.signalCode !== null) {
      const blocked = blockedHere();
      if (blocked === undefined) break;
      const profile = join(part.folder, "resources", "apparmor-profile");
      throw new NotOpened(windowHelp(blocked, profile));
    }
  }
  throw new Error(`The desktop app did not open. ${failed ?? ""}`.trim());
}

/** Asks the app to end, which gives it time to keep what is typed; ends it after that. False when it did not run. */
export async function closeDesktop(home: Home): Promise<boolean> {
  const pid = runningDesktop(home);
  if (pid === undefined) return false;
  process.kill(pid, "SIGTERM");
  for (let waited = 0; waited < FORCE_AFTER_MS; waited += 100) {
    await delay(100);
    if (runningDesktop(home) === undefined) return true;
  }
  process.kill(pid, "SIGKILL");
  return true;
}

/** The app among the computer's applications. It starts the command, which knows the version to open. */
async function launch(home: Home, part: Part): Promise<void> {
  if (process.platform !== "linux") return;
  // As the desktop entry format asks: quoted, with its own marks escaped, and % doubled.
  const command = `"${home.command.replace(/["`$\\]/g, "\\$&")}"`
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "%%");
  const icon = part.icon && join(desktopOf(home).current, part.icon);
  mkdirSync(dirname(home.launcher), { recursive: true });
  // In the place of what is there: agents can write to that folder until the entry is in it, and a link of theirs would
  // lead this elsewhere.
  await writePrivateFile(
    home.launcher,
    `${[
      "[Desktop Entry]",
      "Type=Application",
      "Name=Workstation",
      "Comment=Your agents, projects and studios",
      `Exec=${command} desktop open`,
      ...(icon ? [`Icon=${icon}`] : []),
      "Categories=Development;",
      "StartupWMClass=workstation",
    ].join("\n")}\n`,
  );
}

/** Takes the app away. What it kept stays, as the owner's data does. */
export async function removeDesktop(home: Home): Promise<void> {
  await closeDesktop(home);
  rmSync(desktopOf(home).root, { recursive: true, force: true });
  rmSync(home.launcher, { force: true });
}

/** The desktop app that belongs to the version of Workstation that runs. */
export const desktopDownload = (home: Home): Download | undefined =>
  versionAt(appAt(home.app), "current")?.desktop;

/** Gets a version of the app and puts it beside what is there. Which one opens next stays as it is. */
async function putDesktop(
  home: Home,
  from: Download,
  report: Report,
): Promise<Part> {
  const { root, versions } = desktopOf(home);
  const work = join(root, "download");
  rmSync(work, { recursive: true, force: true });
  const fresh = join(work, "new");
  mkdirSync(fresh, { recursive: true, mode: 0o700 });
  mkdirSync(versions, { recursive: true, mode: 0o700 });
  try {
    const file = await fetchFile(from, join(work, "file"), report);
    report("unpack");
    execFileSync(needSystemProgram("tar"), [
      ...["-xzf", file, "-C", fresh, "--strip-components=1"],
      ...["--no-same-owner", "--no-same-permissions"],
    ]);
    const part = JSON.parse(
      readFileSync(join(fresh, "part.json"), "utf8"),
    ) as Part;
    if (
      part.name !== "desktop" ||
      part.platform !== process.platform ||
      part.arch !== process.arch
    )
      throw new Error("That is not the desktop app for this computer.");
    if (!/^[\w.+-]+$/.test(part.version) || /^\.+$/.test(part.version))
      throw new Error("The desktop app has no proper version.");
    const program = realpathSync(join(fresh, part.program));
    if (!within(program, realpathSync(fresh)))
      throw new Error("The desktop app is not whole.");
    const folder = join(versions, part.version);
    if (folder === openFolder(home))
      throw new Error("Close the desktop app first.");
    rmSync(folder, { recursive: true, force: true });
    renameSync(fresh, folder);
    return part;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Installs a version of the app beside what is there, and makes it the one that opens next. */
export async function installDesktop(
  home: Home,
  from: Download,
  report: Report = () => {},
): Promise<Part> {
  const part = await putDesktop(home, from, report);
  const { versions, current } = desktopOf(home);
  point(current, join(versions, part.version));
  await launch(home, part);
  pruneDesktop(home);
  return part;
}

/** Whether a version of the app is there, whole. */
const isThere = (home: Home, version: string): boolean =>
  existsSync(join(desktopOf(home).versions, version, "part.json"));

/**
 * Before Workstation moves to a version: gets the desktop app that belongs to it, if one is installed, while everything
 * still runs. Afterwards only the link has to move (`matchDesktop`). Says what is wrong.
 */
export async function prepareDesktop(
  home: Home,
  wanted: Download | undefined,
  report: Report = () => {},
): Promise<string | undefined> {
  const now = installedDesktop(home);
  if (now === undefined || wanted === undefined) return undefined;
  if (isThere(home, wanted.version)) return undefined;
  try {
    await putDesktop(home, wanted, report);
    return undefined;
  } catch (error) {
    return staysAt(now, error);
  }
}

const staysAt = (now: Part, error: unknown) =>
  `The desktop app stays at ${now.version}: ${error instanceof Error ? error.message : error}`;

/**
 * Removes the versions of the app that nothing leads to any more, and what a download that was cut off left. The one
 * that opens stays, the one going back leads to, and the one that is open, until the update after it was closed.
 */
export function pruneDesktop(home: Home): void {
  const { root, versions } = desktopOf(home);
  const app = appAt(home.app);
  rmSync(join(root, "download"), { recursive: true, force: true });
  if (!existsSync(versions)) return;
  const keep = new Set([
    ...[installedDesktop(home)?.folder, openFolder(home)].map(
      (folder) => folder && basename(folder),
    ),
    ...allLeft(leftOf(app)).map(({ desktop }) => desktop),
    versionAt(app, "previous")?.desktop?.version,
  ]);
  for (const name of readdirSync(versions))
    if (!keep.has(name))
      rmSync(join(versions, name), { recursive: true, force: true });
}

function point(link: string, folder: string): void {
  const next = `${link}.next`;
  rmSync(next, { force: true });
  symlinkSync(join(basename(dirname(folder)), basename(folder)), next);
  renameSync(next, link);
}

/** After Workstation moved to another version: the desktop app of that one, if one is installed. Says what is wrong. */
export async function matchDesktop(
  home: Home,
  report?: Report,
  /** The one that was there with that version, when it names none. */
  kept?: string,
): Promise<string | undefined> {
  const now = installedDesktop(home);
  const wanted = desktopDownload(home);
  const version = wanted?.version ?? kept;
  if (now === undefined || version === undefined) return undefined;
  if (now.version === version) return undefined;
  const { versions, current } = desktopOf(home);
  try {
    if (isThere(home, version)) point(current, join(versions, version));
    else if (wanted !== undefined) await installDesktop(home, wanted, report);
    else throw new Error(`${version} is no longer here.`);
    return undefined;
  } catch (error) {
    return staysAt(now, error);
  }
}
