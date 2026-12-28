// Folders the owner names or browses: checked, and listed for the pickers.

import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { FolderListing } from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { realSync } from "../../safety/fence/guard.ts";
import { whyNever } from "../../safety/fence/reach.ts";
import { startsIn } from "../../safety/fence/starts.ts";

/** Expands `~`, makes the path absolute and checks it is a folder Core can see. */
async function checkFolder(folder: string): Promise<string> {
  const expanded =
    folder === "~" || folder.startsWith("~/")
      ? `${homedir()}${folder.slice(1)}`
      : folder;
  if (!isAbsolute(expanded)) {
    throw new WorkspaceError(
      400,
      "Give the folder's full path, such as ~/Projects/site.",
    );
  }
  const path = resolve(expanded);
  const found = await stat(path).catch(() => undefined);
  if (found === undefined)
    throw new WorkspaceError(400, `There is no folder at ${path}.`);
  if (!found.isDirectory())
    throw new WorkspaceError(400, `${path} is a file, not a folder.`);
  return path;
}

/**
 * Checks the folders of a project, and drops repeats. Agents may change what is in them, so each is kept as the place
 * it is now, and one that holds the owner's whole home folder, keys or Workstation itself is refused. So is the one that
 * was `agreed` to on a card, when a link has come in its way since.
 */
export async function checkFolders(
  folders: readonly string[],
  agreed?: string,
): Promise<string[]> {
  const checked: string[] = [];
  for (const folder of folders) {
    const path = realSync(await checkFolder(folder));
    const why =
      folder === agreed && path !== agreed
        ? "it leads elsewhere now"
        : whyNever(path);
    if (why !== undefined)
      throw new WorkspaceError(
        400,
        `${path} cannot be a project's folder: ${why}. Agents may change everything in a project's folder, so choose a smaller one.`,
      );
    if (!checked.includes(path)) checked.push(path);
  }
  return checked;
}

/** The folders inside one folder, and with `withFiles` its files, for the pickers. Hidden ones only with `hidden`. */
export async function listFolders(
  path: string | undefined,
  withFiles = false,
  hidden = false,
): Promise<FolderListing> {
  const shown = (name: string) => hidden || !name.startsWith(".");
  const home = homedir();
  const folder =
    path === undefined || path.trim() === "" ? home : await checkFolder(path);
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => {
    throw new WorkspaceError(403, `Core cannot read ${folder}.`);
  });
  const folders = entries
    .filter(
      (entry) =>
        shown(entry.name) && (entry.isDirectory() || entry.isSymbolicLink()),
    )
    .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }));
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  // A link counts only when it leads to a folder.
  const real = [];
  for (const item of folders) {
    const found = await stat(item.path).catch(() => undefined);
    if (found?.isDirectory() === true) real.push(item);
  }
  real.sort(byName);
  const files = withFiles
    ? entries
        .filter((entry) => shown(entry.name) && entry.isFile())
        .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }))
        .sort(byName)
    : undefined;
  const parent = dirname(folder);
  return {
    path: folder,
    ...(parent === folder ? {} : { parent }),
    home,
    ...(startsIn(realSync(folder)) ? { starts: true } : {}),
    folders: real,
    ...(files === undefined ? {} : { files }),
  };
}
