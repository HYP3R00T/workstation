// The Workstation folder (General › Workstation folder, `~/Workstation` unless the owner moved it): a visible place for
// what agents make outside the owner's own repositories.
//
//   ~/Workstation/projects/<name>/              a project made without a folder of its own
//   ~/Workstation/projects/<name>/scratch/      working files for a project whose folder is a repository
//   ~/Workstation/conversations/<title>-<id>/   a conversation outside every project: outputs/ and scratch/
import { mkdir, realpath, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

export const DEFAULT_WORKSTATION_FOLDER = "~/Workstation";

/** `~` expanded (to `home`) and the path made absolute; an empty or relative setting means the default. */
export function workstationRoot(
  setting: string | undefined,
  home: string = homedir(),
): string {
  const value =
    setting === undefined || setting.trim() === ""
      ? DEFAULT_WORKSTATION_FOLDER
      : setting.trim();
  const expanded =
    value === "~" || value.startsWith("~/")
      ? `${home}${value.slice(1)}`
      : value;
  return isAbsolute(expanded)
    ? resolve(expanded)
    : resolve(home, DEFAULT_WORKSTATION_FOLDER.slice(2));
}

/** A name as a folder name: lower case words joined by dashes, at most 48 characters. */
export function folderName(text: string, fallback: string): string {
  const slug = text
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug === "" ? fallback : slug;
}

/** Makes a loose conversation's folder, with `outputs/` and `scratch/`, and returns it. */
export async function makeConversationFolder(
  root: string,
  title: string,
  id: number,
): Promise<string> {
  const folder = join(
    root,
    "conversations",
    `${folderName(title, "conversation")}-${id}`,
  );
  await mkdir(join(folder, "outputs"), { recursive: true });
  await mkdir(join(folder, "scratch"), { recursive: true });
  return folder;
}

/** Makes the folder of a project created without one, and returns it; a taken name gets a number. */
export async function makeProjectFolder(
  root: string,
  name: string,
): Promise<string> {
  const base = folderName(name, "project");
  for (let n = 1; n < 1000; n += 1) {
    const folder = join(root, "projects", n === 1 ? base : `${base}-${n}`);
    try {
      await mkdir(join(root, "projects"), { recursive: true });
      await mkdir(folder);
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error(`No free folder name for ${name}.`);
}

/** Where a project's agents keep working files, outside its repositories. */
export function projectScratch(root: string, name: string): string {
  return join(root, "projects", folderName(name, "project"), "scratch");
}

/**
 * Removes a conversation's own folder, only when it is inside `<root>/conversations/` (after symlinks), so a setting
 * changed since, or a folder moved, can never remove anything else.
 */
export async function removeConversationFolder(
  root: string,
  folder: string,
): Promise<boolean> {
  const base = await realpath(join(root, "conversations")).catch(
    () => undefined,
  );
  const real = await realpath(folder).catch(() => undefined);
  if (base === undefined || real === undefined) return false;
  const inside = relative(base, real);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
    return false;
  if (inside.includes("/") || inside.includes("\\")) return false;
  await rm(real, { recursive: true, force: true });
  return true;
}
