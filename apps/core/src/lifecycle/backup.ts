// Backups: one file with the owner's folder, a consistent copy of the conversation store, and what is worth keeping of
// this computer's own folder. Secrets go in as they are stored, encrypted, and their key does not; sign-ins, the owner
// token and settings for this computer are left out. Restoring checks the file first, and keeps what it replaces.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { durableVersion } from "../engine/durable-info.ts";
import { needSystemProgram } from "../fence/system-programs.ts";
import { SecretStore } from "../secrets/store.ts";
import { copyDatabase, STUDIO_DATABASE } from "../storage/database-copy.ts";
import {
  type DataFolder,
  dataFolderAt,
  type Home,
  writePrivateFile,
} from "../storage/home.ts";

const FORMAT = 1;
const STORE = "durable.sqlite";
const MANIFEST = "manifest.json";
const NAME =
  /^workstation-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)(-daily|-update)?\.tar\.gz$/;

/** Folders that are built or installed again from what is beside them. */
/** A studio's database with the files SQLite keeps beside it. */
const DATABASE_FILE = /^(studios|data)\/[^/]+\/data\.sqlite(-wal|-shm)?$/;
const REBUILT = new Set(["node_modules", ".build", ".venv", "__pycache__"]);
/** What is kept of the machine folder, from its `core/`. */
const MACHINE = ["secrets.json", "usage-days.json", "activity.json"];

/** What ran and what the owner agreed to. A restore never takes the place of the one that is there. */
const RECORD = "record.sqlite";

type Manifest = {
  format: number;
  at: number;
  /** The Pi Durable that wrote the store: an older one cannot open it. */
  pi: string;
  /** The owner's folder's name in the archive. */
  folder: string;
  files: number;
  bytes: number;
  store?: { sha256: string };
};

export type BackupFile = {
  name: string;
  at: number;
  size: number;
  daily: boolean;
  /** Made before an update. */
  update: boolean;
};

/** Why it was made, when not by hand. These are thinned out, each kind by itself. */
export type BackupKind = "daily" | "update";

const run = promisify(execFile);
const tar = (args: readonly string[]) =>
  run(needSystemProgram("tar"), args, {
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C" },
  });

/** The backups in a folder, newest first. */
export async function listBackups(folder: string): Promise<BackupFile[]> {
  const found = [];
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    const [, day, h, m, s, kind] = NAME.exec(name) ?? [];
    if (day === undefined) continue;
    const { size } = await stat(join(folder, name));
    found.push({
      name,
      at: Date.parse(`${day}T${h}:${m}:${s}Z`),
      size,
      daily: kind === "-daily",
      update: kind === "-update",
    });
  }
  return found.sort((a, b) => b.at - a.at);
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

const inside = (folder: string, path: string): boolean => {
  const from = relative(folder, path);
  return from === "" || (!from.startsWith("..") && !isAbsolute(from));
};

/** Every file, link and empty folder below `root`, from it, with their size together. */
async function filesOf(
  root: string,
): Promise<{ paths: string[]; databases: string[]; bytes: number }> {
  const paths: string[] = [];
  const databases: string[] = [];
  let bytes = 0;
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    if (entries.length === 0 && folder !== "") paths.push(folder);
    for (const entry of entries) {
      const path = folder === "" ? entry.name : join(folder, entry.name);
      if (entry.isDirectory()) {
        // The live store changes as it is copied; a copy of its own goes in instead.
        if (REBUILT.has(entry.name) || path === "state") continue;
        // Studios' old data and half-made copies of it.
        if (/^(studios|data)$/.test(folder) && entry.name.startsWith("."))
          continue;
        await walk(path);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        // A studio's database may change as it is copied too.
        if (DATABASE_FILE.test(path)) {
          if (path.endsWith(STUDIO_DATABASE)) databases.push(path);
          continue;
        }
        paths.push(path);
        bytes +=
          (await lstat(join(root, path)).catch(() => undefined))?.size ?? 0;
      }
    }
  };
  await walk("");
  return { paths, databases, bytes };
}

/** Makes a backup in `into` while Core may be running, then removes those of its kind beyond `keep`; returns its file. */
export async function makeBackup(options: {
  home: Home;
  data: DataFolder;
  into: string;
  kind?: BackupKind | undefined;
  keep?: number;
  /** Those that are still needed, however old. */
  spare?: readonly string[];
  now?: Date;
}): Promise<string> {
  const { home, data, into, kind } = options;
  if (inside(data.root, into))
    throw new Error("Backups cannot be kept inside the folder they are of.");
  await mkdir(into, { recursive: true, mode: 0o700 });
  const stage = join(into, `.making-${randomUUID()}`);
  try {
    await mkdir(join(stage, "machine"), { recursive: true, mode: 0o700 });
    const store = join(stage, STORE);
    const kept = existsSync(data.durable);
    if (kept) copyDatabase(data.durable, store);
    for (const name of MACHINE)
      await cp(join(home.core, name), join(stage, "machine", name)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        },
      );
    if (existsSync(home.record))
      copyDatabase(home.record, join(stage, "machine", RECORD));
    if (existsSync(home.studios))
      await cp(home.studios, join(stage, "machine/studios"), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (path) => !REBUILT.has(basename(path)),
      });
    const { paths, databases, bytes } = await filesOf(data.root);
    const { bavail, bsize } = await statfs(into);
    if (bavail * bsize < bytes)
      throw new Error("There is not enough free space for a backup.");
    const now = options.now ?? new Date();
    const folder = basename(data.root);
    const copies = join(stage, "copies");
    await mkdir(copies);
    for (const path of databases) {
      await mkdir(join(copies, folder, dirname(path)), { recursive: true });
      copyDatabase(join(data.root, path), join(copies, folder, path));
    }
    const manifest: Manifest = {
      format: FORMAT,
      at: now.getTime(),
      pi: durableVersion,
      folder,
      files: paths.length + databases.length,
      bytes,
      ...(kept ? { store: { sha256: await sha256(store) } } : {}),
    };
    await writeFile(join(stage, MANIFEST), JSON.stringify(manifest, null, 2));
    await writeFile(
      join(stage, "list"),
      paths.map((path) => `${join(folder, path)}\0`).join(""),
    );
    const name = `workstation-${now.toISOString().slice(0, 19).replaceAll(":", "-")}${kind === undefined ? "" : `-${kind}`}.tar.gz`;
    const part = join(stage, "part");
    await tar([
      "-czf",
      part,
      "-C",
      stage,
      MANIFEST,
      ...(kept ? [STORE] : []),
      "machine",
      "-C",
      copies,
      ...databases.map((path) => join(folder, path)),
      "-C",
      dirname(data.root),
      "--no-recursion",
      // A file that changes or goes while it is read does not spoil the rest.
      "--warning=no-file-changed",
      "--ignore-failed-read",
      "--null",
      "--verbatim-files-from",
      "-T",
      join(stage, "list"),
    ]).catch((error: { code?: number; stderr?: string }) => {
      if (error.code !== 1) throw new Error(error.stderr || String(error));
    });
    await chmod(part, 0o600);
    // On the disk before anything counts on it.
    const written = await open(part, "r+");
    await written.sync().finally(() => written.close());
    await rename(part, join(into, name));
    if (kind !== undefined && options.keep !== undefined)
      for (const old of (await listBackups(into))
        .filter((item) => item[kind])
        .slice(options.keep)
        .filter(
          ({ name }) => options.spare?.includes(join(into, name)) !== true,
        ))
        await rm(join(into, old.name), { force: true });
    return join(into, name);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

const newer = (one: string, two: string): boolean =>
  one.localeCompare(two, "en", { numeric: true }) > 0;

/** Unpacks a backup into the empty folder `into` and checks all of it; throws, in plain words, when it is not whole. */
async function unpack(file: string, into: string): Promise<Manifest> {
  let manifest: Manifest;
  try {
    const { stdout } = await tar(["-xzOf", file, MANIFEST]);
    manifest = JSON.parse(stdout) as Manifest;
  } catch {
    throw new Error("The file is damaged or is not a backup of Workstation.");
  }
  if (manifest.format !== FORMAT || newer(manifest.pi, durableVersion))
    throw new Error(
      "The backup was made by a newer Workstation. Update this one first.",
    );
  await mkdir(into, { recursive: true, mode: 0o700 });
  const { bavail, bsize } = await statfs(into);
  if (bavail * bsize < manifest.bytes * 1.1)
    throw new Error("There is not enough free space to unpack it.");
  await tar(["-xzf", file, "-C", into, "--no-same-owner"]).catch(() => {
    throw new Error("The file is damaged.");
  });
  const folder = join(into, manifest.folder);
  if (basename(folder) !== manifest.folder || !existsSync(folder))
    throw new Error("The backup has no Workstation folder in it.");
  if (manifest.store !== undefined) {
    const store = join(into, STORE);
    if (!existsSync(store) || (await sha256(store)) !== manifest.store.sha256)
      throw new Error("The conversations in the backup are damaged.");
    const db = new DatabaseSync(store, { readOnly: true });
    try {
      const [found] = db.prepare("PRAGMA integrity_check").all();
      if (Object.values(found ?? {})[0] !== "ok")
        throw new Error("The conversations in the backup are damaged.");
    } finally {
      db.close();
    }
  }
  return manifest;
}

/** Whether a backup is whole and this Workstation can use it; throws when not. Changes nothing. */
export async function checkBackup(
  file: string,
): Promise<{ at: number; files: number }> {
  const stage = join(dirname(file), `.checking-${randomUUID()}`);
  try {
    const { at, files } = await unpack(file, stage);
    return { at, files };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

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
  const drop = () => rm(stage, { recursive: true, force: true });
  let manifest: Manifest;
  try {
    manifest = await unpack(file, stage);
  } catch (error) {
    await drop();
    throw error;
  }
  const swap = async (): Promise<Restored> => {
    const restored = join(stage, manifest.folder);
    const state = join(restored, "state");
    await mkdir(state, { recursive: true, mode: 0o700 });
    if (manifest.store !== undefined)
      await rename(join(stage, STORE), join(state, STORE));
    await holdPast(dataFolderAt(restored).schedules);
    const before = `${data.root}-before-restore-${stamp}`;
    const machineBefore = join(before, "machine");
    const leftOut: string[] = [];
    const machine: string[] = [];
    for (const name of MACHINE) {
      const path = join(stage, "machine", name);
      if (!existsSync(path)) continue;
      // Secrets only open with the key they were saved under, which never leaves its computer.
      if (
        name === "secrets.json" &&
        !(await SecretStore.open(path, home.secretsKey)
          .then((store) => store.allValues() !== undefined)
          .catch(() => false))
      ) {
        leftOut.push("Secrets: they were saved on another computer.");
        continue;
      }
      machine.push(name);
    }
    const revert = async () => {
      if (!existsSync(before)) return;
      await rm(data.root, { recursive: true, force: true });
      for (const name of machine) {
        await rm(join(home.core, name), { force: true });
        if (existsSync(join(machineBefore, name)))
          await rename(join(machineBefore, name), join(home.core, name));
      }
      if (existsSync(join(machineBefore, "studios"))) {
        await rm(home.studios, { recursive: true, force: true });
        await rename(join(machineBefore, "studios"), home.studios);
      }
      await rm(machineBefore, { recursive: true, force: true });
      await rename(before, data.root);
    };
    await rename(data.root, before);
    try {
      await rename(restored, data.root);
      await mkdir(machineBefore, { recursive: true, mode: 0o700 });
      for (const name of machine) {
        if (existsSync(join(home.core, name)))
          await cp(join(home.core, name), join(machineBefore, name));
        await cp(join(stage, "machine", name), join(home.core, name));
      }
      if (existsSync(join(stage, "machine/studios"))) {
        if (existsSync(home.studios))
          await cp(home.studios, join(machineBefore, "studios"), {
            recursive: true,
            verbatimSymlinks: true,
          });
        await cp(join(stage, "machine/studios"), home.studios, {
          recursive: true,
          verbatimSymlinks: true,
        });
      }
      if (
        existsSync(join(stage, "machine", RECORD)) &&
        !existsSync(home.record)
      )
        await cp(join(stage, "machine", RECORD), home.record);
      // The search index is of the other conversations; it is made again.
      for (const end of ["", "-wal", "-shm"])
        await rm(`${home.search}${end}`, { force: true });
    } catch (error) {
      await revert();
      throw error;
    } finally {
      await drop();
    }
    return { before, leftOut, revert };
  };
  return { swap, drop };
}

/** The lines of a report file, newest last; for the last outcome. */
export async function lastLine<T>(path: string): Promise<T | undefined> {
  const line = (await readFile(path, "utf8").catch(() => ""))
    .trim()
    .split("\n")
    .at(-1);
  try {
    return line === undefined || line === ""
      ? undefined
      : (JSON.parse(line) as T);
  } catch {
    return undefined;
  }
}
