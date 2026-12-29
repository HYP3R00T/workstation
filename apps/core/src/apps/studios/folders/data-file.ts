// A studio's data as one file to keep or to take to another computer: everything in its data folder, its database
// copied whole while the studio runs. Its settings, secrets and code are not in it.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { RequestError } from "../../../base/shared/errors.ts";
import { needSystemProgram } from "../../../base/shared/system-programs.ts";
import {
  copyDatabase,
  STUDIO_DATABASE as DATABASE,
} from "../../../base/storage/database-copy.ts";
import { staged } from "../../../safety/fence/guard.ts";
import { STUDIO_JOBS } from "../inside/jobs.ts";

const run = promisify(execFile);
const tar = (args: readonly string[]) => run(needSystemProgram("tar"), args);
const ABOUT = "studio-data.json";
/** Not data: builds, what this computer has it doing, and which conversations it opened here. */
const STAYS = new Set([".build", "conversations.json", STUDIO_JOBS]);
const ofDatabase = (name: string) => name.startsWith(DATABASE);

/** Writes the data in `folder` to a file; gives its path, in a temporary folder of its own for the caller to remove. */
export async function packData(
  studio: { id: string; name: string },
  folder: string,
): Promise<string> {
  await mkdir(folder, { recursive: true });
  const stage = await staged("data");
  try {
    const data = join(stage, "data");
    await cp(folder, data, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) =>
        dirname(path) !== folder ||
        !(STAYS.has(basename(path)) || ofDatabase(basename(path))),
    });
    if (existsSync(join(folder, DATABASE)))
      copyDatabase(join(folder, DATABASE), join(data, DATABASE));
    await writeFile(
      join(stage, ABOUT),
      JSON.stringify({ format: 1, id: studio.id, name: studio.name }),
    );
    const file = join(stage, `${studio.id}-data.tar.gz`);
    await tar(["-czf", file, "-C", stage, ABOUT, "data"]);
    await rm(data, { recursive: true });
    return file;
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Puts the data of `file` in place of what is in `folder`, which nothing may have open; gives where the old data went.
 */
export async function unpackData(
  id: string,
  file: string,
  folder: string,
): Promise<string> {
  await mkdir(folder, { recursive: true });
  const stage = await mkdtemp(join(dirname(folder), ".import-"));
  try {
    await tar(["-xzf", file, "-C", stage, "--no-same-owner"]).catch(() => {
      throw new RequestError(400, "It is not a file of a studio's data.");
    });
    const about = JSON.parse(
      await readFile(join(stage, ABOUT), "utf8").catch(() => "{}"),
    ) as { format?: number; id?: string; name?: string };
    if (about.format !== 1 || !existsSync(join(stage, "data")))
      throw new RequestError(400, "It is not a file of a studio's data.");
    if (about.id !== id)
      throw new RequestError(400, `It is the data of ${about.name}.`);
    for (const entry of await readdir(join(stage, "data"), {
      recursive: true,
      withFileTypes: true,
    }))
      if (!entry.isFile() && !entry.isDirectory())
        throw new RequestError(
          400,
          `It holds a link, ${entry.name}, which could lead anywhere.`,
        );
    for (const name of STAYS)
      if (existsSync(join(folder, name)))
        await cp(join(folder, name), join(stage, "data", name), {
          recursive: true,
          force: true,
        });
    const old = join(
      dirname(folder),
      ".replaced",
      `${id}-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}`,
    );
    await mkdir(dirname(old), { recursive: true });
    await rename(folder, old);
    await rename(join(stage, "data"), folder);
    return old;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
