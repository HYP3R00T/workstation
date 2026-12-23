// Putting a backup back. It is unpacked beside the owner's folder and checked first, and what it replaces is kept.
//
// The folder changes places in two steps, and more is copied after them. Cut off in between, as by a power cut, there
// would be no folder, and the next Core would begin with an empty one. So what is under way is written down first
// (core/restoring.json), and whatever comes next does the rest: Core before it opens anything, and each program here
// that moves the data. Every step can be done again.
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { SecretStore } from "../secrets/store.ts";
import { readJson } from "../storage/app.ts";
import {
  type DataFolder,
  dataFolderAt,
  type Home,
  writePrivateFile,
} from "../storage/home.ts";
import { acquireLock } from "../storage/lock.ts";
import { MACHINE, type Manifest, RECORD, STORE, unpack } from "./backup.ts";

/** Switches off one-off schedules whose time has passed: most ran after the backup was made, and would run again. */
async function holdPast(path: string): Promise<void> {
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined) return;
  try {
    const file = JSON.parse(text) as {
      schedules: { when?: { kind?: string }; nextAt?: number }[];
    };
    const schedules = file.schedules.map((item) =>
      item.when?.kind === "once" && (item.nextAt ?? 0) <= Date.now()
        ? { ...item, enabled: false }
        : item,
    );
    await writePrivateFile(
      path,
      `${JSON.stringify({ ...file, schedules }, null, 2)}\n`,
    );
  } catch {
    // Core says what is wrong with it.
  }
}

export type Restored = {
  /** Where what was there is kept. */
  before: string;
  /** What could not be brought back, in words. */
  leftOut: string[];
  /** Puts back what was there before. */
  revert: () => Promise<void>;
};

/** A restore under way. */
type Work = {
  /** The owner's folder, and where what was there is kept. */
  root: string;
  before: string;
  /** Where the backup is unpacked, with the owner's folder in it under this name. */
  stage: string;
  folder: string;
  /** Which of the machine folder's files it brings, and which of them were there. */
  machine: string[];
  had: string[];
  /** It is being taken back. */
  undo?: boolean;
};

const workFile = (home: Home) => join(home.core, "restoring.json");
const begin = (home: Home, work: Work) =>
  writePrivateFile(workFile(home), `${JSON.stringify(work)}\n`);
const end = (home: Home) => rm(workFile(home), { force: true });
const drop = (path: string) => rm(path, { recursive: true, force: true });

/** Copies a file or folder whole or not at all. */
async function copyWhole(from: string, to: string): Promise<void> {
  const part = `${to}.part`;
  await drop(part);
  await cp(from, part, { recursive: true, verbatimSymlinks: true });
  await rename(part, to);
}

/** Puts what was unpacked in place. */
async function place(home: Home, work: Work): Promise<void> {
  const { root, before, stage } = work;
  const restored = join(stage, work.folder);
  if (existsSync(restored)) {
    if (existsSync(root))
      // With both there, an older Core began an empty folder after the restore was cut off. That is kept too.
      await rename(
        root,
        existsSync(before) ? `${before}-between-${Date.now()}` : before,
      );
    await rename(restored, root);
  }
  const kept = join(before, "machine");
  await mkdir(kept, { recursive: true, mode: 0o700 });
  for (const name of work.machine) {
    const now = join(home.core, name);
    if (work.had.includes(name) && !existsSync(join(kept, name)))
      await copyWhole(now, join(kept, name));
    await copyWhole(join(stage, "machine", name), now);
  }
  const studios = join(stage, "machine/studios");
  if (existsSync(studios)) {
    if (existsSync(home.studios) && !existsSync(join(kept, "studios")))
      await copyWhole(home.studios, join(kept, "studios"));
    await cp(studios, home.studios, {
      recursive: true,
      verbatimSymlinks: true,
    });
  }
  const record = join(stage, "machine", RECORD);
  if (existsSync(record) && !existsSync(home.record))
    await copyWhole(record, home.record);
  await dropSearch(home);
}

/** The search index is of the other conversations; it is made again. */
async function dropSearch(home: Home): Promise<void> {
  for (const end of ["", "-wal", "-shm"])
    await rm(`${home.search}${end}`, { force: true });
}

/** Puts back what a restore replaced. */
async function putBack(home: Home, work: Work): Promise<void> {
  const { root, before, stage } = work;
  const undone = `${stage}-undone`;
  if (existsSync(before)) {
    const kept = join(before, "machine");
    for (const name of work.machine)
      if (!work.had.includes(name))
        await rm(join(home.core, name), { force: true });
      else if (existsSync(join(kept, name)))
        await rename(join(kept, name), join(home.core, name));
    if (existsSync(join(kept, "studios"))) {
      await drop(home.studios);
      await rename(join(kept, "studios"), home.studios);
    }
    await dropSearch(home);
    await drop(kept);
    if (existsSync(root)) {
      await drop(undone);
      await rename(root, undone);
    }
    await rename(before, root);
  }
  await drop(undone);
}

/** Only while no Core runs, nor another program moves the data: it takes Core's own lock, which ends with its program. */
async function alone<T>(home: Home, work: () => Promise<T>): Promise<T> {
  const lock = acquireLock(home.lock);
  try {
    return await work();
  } finally {
    lock.release();
  }
}

/** Does the rest of a restore that was cut off, if there is one. No Core may run. */
export async function finishRestore(home: Home): Promise<void> {
  if (!existsSync(workFile(home))) return;
  await alone(home, async () => {
    const work = readJson<Work>(workFile(home));
    if (work === undefined) return;
    // Without what was unpacked it was being taken back too, and there was no room to write that down.
    const back = work.undo === true || !existsSync(work.stage);
    await (back ? putBack(home, work) : place(home, work));
    await end(home);
    await drop(work.stage);
  });
}

/** The machine folder's files in a backup that this computer can use, and what it cannot, in words. */
async function usable(home: Home, stage: string) {
  const machine: string[] = [];
  const leftOut: string[] = [];
  for (const name of MACHINE) {
    const path = join(stage, "machine", name);
    if (!existsSync(path)) continue;
    // Secrets only open with the key they were saved under, which never leaves its computer.
    if (
      name === "secrets.json" &&
      !(await SecretStore.open(path, home.secretsKey)
        .then((store) => store.allValues() !== undefined)
        .catch(() => false))
    )
      leftOut.push("Secrets: they were saved on another computer.");
    else machine.push(name);
  }
  return { machine, leftOut };
}

/**
 * Prepares a restore beside the owner's folder; `swap` then puts it in place, and must run while Core is stopped.
 * What is replaced is kept.
 */
export async function prepareRestore(
  file: string,
  home: Home,
  data: DataFolder,
  now = new Date(),
): Promise<{ swap: () => Promise<Restored>; drop: () => Promise<void> }> {
  const stamp = now.toISOString().slice(0, 23).replace(/[:.]/g, "-");
  // Beside the folder, so that putting it in place is one rename.
  const stage = `${data.root}.restoring-${stamp}`;
  let manifest: Manifest;
  try {
    manifest = await unpack(file, stage);
  } catch (error) {
    await drop(stage);
    throw error;
  }
  const swap = () =>
    alone(home, async (): Promise<Restored> => {
      const restored = join(stage, manifest.folder);
      const state = join(restored, "state");
      await mkdir(state, { recursive: true, mode: 0o700 });
      if (manifest.store !== undefined)
        await rename(join(stage, STORE), join(state, STORE));
      await holdPast(dataFolderAt(restored).schedules);
      const { machine, leftOut } = await usable(home, stage);
      const work: Work = {
        ...{ root: data.root, stage, folder: manifest.folder, machine },
        before: `${data.root}-before-restore-${stamp}`,
        had: machine.filter((name) => existsSync(join(home.core, name))),
      };
      const undo = async () => {
        // A full disk may not even take the note; putting back needs no room.
        await begin(home, { ...work, undo: true }).catch(() => {});
        await putBack(home, work);
        await end(home);
      };
      try {
        await begin(home, work);
        await place(home, work);
        await end(home);
      } catch (error) {
        await undo();
        throw error;
      } finally {
        await drop(stage);
      }
      return {
        before: work.before,
        leftOut,
        revert: () => alone(home, undo),
      };
    });
  return { swap, drop: () => drop(stage) };
}
