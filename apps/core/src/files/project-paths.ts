// The paths the message box offers after "@": files and folders inside a project's folder, as paths relative to it. A
// query like `src/co` lists the entries of `src` that start with `co`; a bare name searches a few levels down, with
// names that start with it first. Nothing outside the folder is ever listed, links included.
import { readdir, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export type PathEntry = {
  /** Relative to the project's folder, with `/` and a trailing `/` for a folder. */
  path: string;
  dir: boolean;
};

const MAX_ENTRIES = 80;
const MAX_VISITED = 3000;
const MAX_DEPTH = 4;
/** Left out of listings unless the query goes into them. */
const NOISE = new Set([".git", "node_modules", ".DS_Store"]);

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep));
}

async function list(
  dir: string,
): Promise<{ name: string; dir: boolean }[] | undefined> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    // Links are left out: they may lead anywhere.
    return entries
      .filter((entry) => !entry.isSymbolicLink())
      .map((entry) => ({ name: entry.name, dir: entry.isDirectory() }));
  } catch {
    return undefined;
  }
}

function order(a: PathEntry, b: PathEntry): number {
  if (a.dir !== b.dir) return a.dir ? -1 : 1;
  return a.path.localeCompare(b.path);
}

/** The entries of `root` that `query` names the start of, or contains in a name when it has no `/`. */
export async function listProjectPaths(
  root: string,
  query: string,
): Promise<PathEntry[]> {
  const base = await realpath(root).catch(() => undefined);
  if (base === undefined) return [];
  const slash = query.lastIndexOf("/");
  const dirPart = slash === -1 ? "" : query.slice(0, slash + 1);
  const name = slash === -1 ? query : query.slice(slash + 1);
  const wanted = name.toLowerCase();
  const target = await realpath(join(base, dirPart)).catch(() => undefined);
  if (target === undefined || !inside(base, target)) return [];
  const showHidden = name.startsWith(".");
  const skip = (entry: string) =>
    NOISE.has(entry) || (!showHidden && entry.startsWith("."));

  const direct = await list(target);
  if (direct === undefined) return [];
  const found: PathEntry[] = direct
    .filter(
      (entry) =>
        !skip(entry.name) && entry.name.toLowerCase().startsWith(wanted),
    )
    .map((entry) => ({
      path: `${dirPart}${entry.name}${entry.dir ? "/" : ""}`,
      dir: entry.dir,
    }))
    .sort(order);
  // A bare name also looks further down, for a file deep in the project.
  if (dirPart === "" && wanted !== "") {
    const seen = new Set(found.map((entry) => entry.path));
    const deeper: PathEntry[] = [];
    let visited = 0;
    let level: string[] = [""];
    for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth += 1) {
      const next: string[] = [];
      for (const prefix of level) {
        const entries = await list(join(target, prefix));
        if (entries === undefined) continue;
        for (const entry of entries) {
          visited += 1;
          if (visited > MAX_VISITED) break;
          if (skip(entry.name)) continue;
          const path = `${prefix}${entry.name}${entry.dir ? "/" : ""}`;
          if (entry.dir && !entry.name.startsWith(".")) next.push(path);
          if (
            prefix !== "" &&
            entry.name.toLowerCase().includes(wanted) &&
            !seen.has(path)
          ) {
            seen.add(path);
            deeper.push({ path, dir: entry.dir });
          }
        }
      }
      level = next;
    }
    deeper.sort(order);
    found.push(...deeper);
  }
  return found.slice(0, MAX_ENTRIES);
}
