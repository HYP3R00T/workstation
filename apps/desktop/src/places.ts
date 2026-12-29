// Where the app keeps its things, and what it knows of itself. Everything it keeps is in Core's own hidden folder
// (docs/develop/parts.md), because its cookies are a sign-in.
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { Log } from "./log.ts";

/** The app's own folder, with `part.json` in it. */
export const FOLDER = dirname(process.execPath);

export type Part = {
  version: string;
  protocol: number;
  program: string;
  /** The app of Workstation Dev. */
  dev?: boolean;
};

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}
export const partIn = (folder: string): Part | undefined =>
  readJson<Part>(join(folder, "part.json"));

const USUAL = join(homedir(), ".workstation");
/** The app of Workstation Dev never takes the owner's own Workstation for its own, however it is started. */
const DEFAULT = partIn(FOLDER)?.dev === true ? `${USUAL}-dev` : USUAL;
export const HOME = resolve(process.env.WORKSTATION_HOME || DEFAULT);
export const IS_USUAL = HOME === USUAL;

/** The command by a path that no agent can change; `~/.local/bin/workstation` could be another program by now. */
export const COMMAND = join(HOME, "app", "current", "bin", "workstation");
/** What the app keeps. */
export const KEPT = join(HOME, "core", "desktop");
/** For what must not lie in /tmp, which agents share: the socket a second start speaks to, and a download. */
export const PRIVATE_TMP = join(KEPT, "tmp");

/** What the app did, for when something goes wrong. */
export const log = new Log(join(HOME, "logs", "desktop.log"));

/** Where `workstation desktop` puts the app: its versions, and `current`, which says which one opens. */
export const INSTALLED = join(HOME, "app", "desktop");
const CURRENT = join(INSTALLED, "current");
const RUNNING = join(INSTALLED, "running.json");

/** Whether this is the app that `workstation desktop` installed, and not one opened from a download. */
export const IS_INSTALLED = FOLDER.startsWith(INSTALLED + sep);

/** The version that opens next. */
export function nextVersion():
  | { version: string; program: string }
  | undefined {
  try {
    const folder = join(INSTALLED, "versions", basename(readlinkSync(CURRENT)));
    const part = partIn(folder);
    return (
      part && { version: part.version, program: join(folder, part.program) }
    );
  } catch {
    return undefined;
  }
}
export function makePlaces(): void {
  mkdirSync(PRIVATE_TMP, { recursive: true, mode: 0o700 });
}
/** What an install that was cut off left. Only for the app that runs alone: the folder holds its socket too. */
export function tidy(): void {
  for (const name of readdirSync(PRIVATE_TMP))
    if (name.startsWith("install-"))
      rmSync(join(PRIVATE_TMP, name), { recursive: true, force: true });
}

function write(path: string, value: unknown): void {
  writeFileSync(`${path}.next`, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  renameSync(`${path}.next`, path);
}

/** Says that the app runs, for the command. */
export function sayRunning(version: string): void {
  if (IS_INSTALLED) write(RUNNING, { pid: process.pid, version });
}
export function sayEnded(): void {
  if (IS_INSTALLED && readJson<{ pid: number }>(RUNNING)?.pid === process.pid)
    rmSync(RUNNING, { force: true });
}

export type Settings = {
  /** Whether the graphics card draws the window. It does unless the owner switched it off. */
  acceleration: boolean;
  window?: {
    x: number;
    y: number;
    width: number;
    height: number;
    maximized: boolean;
  };
};
const SETTINGS = join(KEPT, "settings.json");
export const settings = (): Settings => ({
  acceleration: true,
  ...readJson<Partial<Settings>>(SETTINGS),
});
export function keep(change: Partial<Settings>): void {
  mkdirSync(KEPT, { recursive: true, mode: 0o700 });
  write(SETTINGS, { ...settings(), ...change });
}
