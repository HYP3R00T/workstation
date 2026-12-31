// The folders the owner lately worked in with other programs, offered as projects. It goes by where conversations were
// held and never reads what was said.
import { lstat, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { UsedFolder } from "@workstation/protocol";
import { realSync, within } from "../../safety/fence/guard.ts";
import { inTemp, whyNever } from "../../safety/fence/reach.ts";
import { startsIn } from "../../safety/fence/starts.ts";
import { each } from "./reader.ts";

/** A folder that is no repository counts from so many conversations on: some programs make a new folder for each. */
const OFTEN = 3;
const MOST = 12;

const isFolder = (path: string): Promise<boolean> =>
  stat(path).then(
    (found) => found.isDirectory(),
    () => false,
  );

/**
 * The repository a folder is in, read from its files, so nothing is started for it. A worktree counts as the
 * repository it belongs to.
 */
async function repositoryOf(folder: string): Promise<string | undefined> {
  for (let at = folder; ; at = dirname(at)) {
    const mark = await lstat(join(at, ".git")).catch(() => undefined);
    if (mark?.isDirectory()) return at;
    if (mark?.isFile() && mark.size < 4096) {
      const text = await readFile(join(at, ".git"), "utf8").catch(() => "");
      const main = /^gitdir:\s*(.+?)\/\.git\/worktrees\/[^/]+\s*$/m.exec(text);
      return main?.[1] === undefined ? at : resolve(at, main[1]);
    }
    if (dirname(at) === at) return undefined;
  }
}

/** Last used first. `taken` are folders that need no offer: those of projects, and the owner's Workstation folder. */
export async function usedFolders(
  talks: readonly { folder?: string | undefined; changedAt: number }[],
  { home, taken }: { home: string; taken: readonly string[] },
): Promise<UsedFolder[]> {
  const held = new Map<string, { times: number; lastAt: number }>();
  const count = (
    into: typeof held,
    path: string,
    times: number,
    at: number,
  ) => {
    const before = into.get(path);
    into.set(path, {
      times: (before?.times ?? 0) + times,
      lastAt: Math.max(before?.lastAt ?? 0, at),
    });
  };
  for (const { folder, changedAt } of talks)
    if (folder?.startsWith("/")) count(held, resolve(folder), 1, changedAt);

  const places = new Map<string, { times: number; lastAt: number }>();
  const repositories = new Set<string>();
  await each([...held], async ([folder, { times, lastAt }]) => {
    if (!(await isFolder(folder))) return;
    const repository = await repositoryOf(folder);
    if (repository !== undefined && !(await isFolder(repository))) return;
    const place = realSync(repository ?? folder);
    if (repository !== undefined) repositories.add(place);
    count(places, place, times, lastAt);
  });

  const ownHome = realSync(home);
  const known = taken.map(realSync);
  const fits = (path: string, times: number) =>
    (repositories.has(path) || times >= OFTEN) &&
    !known.some((one) => within(path, one) || within(one, path)) &&
    !inTemp(path, ownHome) &&
    // Hidden folders of the home folder are programs' own.
    !(
      within(path, ownHome) &&
      relative(ownHome, path)
        .split("/")
        .some((part) => part.startsWith("."))
    ) &&
    whyNever(path) === undefined;
  return [...places]
    .filter(([path, { times }]) => fits(path, times))
    .sort(([, a], [, b]) => b.lastAt - a.lastAt)
    .slice(0, MOST)
    .map(([path, { lastAt }]) => ({
      path,
      name: basename(path),
      lastAt,
      ...(startsIn(path) ? { starts: true } : {}),
    }));
}
