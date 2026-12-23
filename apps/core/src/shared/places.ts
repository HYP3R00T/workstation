// Where skills, personas, hooks and the rest are looked for, the same for every kind. Nearest first:
//
//   a project's `.agents/<kind>`, from the folder worked in up to the repository's root; a studio's own `<kind>` too
//   the owner's `<kind>` in the Workstation folder, for every project
//   `~/.agents/<kind>`, which other agent programs read as well
//
// Of two with one name the nearest is the one. See docs/designs/agents.md.
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";

export type PlaceKind = "skills" | "agents" | "hooks" | "tools" | "mcp";

export type Place = {
  path: string;
  /** The folder it belongs to: the project's, the studio's or the owner's. */
  base: string;
  level: "project" | "owner" | "home";
  label: string;
};

const exists = async (path: string): Promise<boolean> =>
  (await stat(path).catch(() => undefined)) !== undefined;

/** The folders a project folder's own things come from: the folder and each parent up to the repository's root. */
export async function projectDirs(
  folder: string,
  userHome: string,
): Promise<string[]> {
  const dirs: string[] = [];
  let current = folder;
  for (;;) {
    if (current === userHome) break;
    dirs.push(current);
    if (await exists(join(current, ".git"))) return dirs;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  // Outside a repository only the folder itself counts.
  return dirs.slice(0, 1);
}

/** What a project's folder brings for work in it, nearest first. */
export async function projectPlaces(
  kind: PlaceKind,
  folder: string,
  userHome: string,
): Promise<Place[]> {
  const places: Place[] = [];
  for (const base of await projectDirs(folder, userHome)) {
    places.push({
      path: join(base, ".agents", kind),
      base,
      level: "project",
      label: "Project .agents",
    });
    if (await exists(join(base, "studio.json")))
      places.push({
        path: join(base, kind),
        base,
        level: "project",
        label: "This studio",
      });
  }
  return places;
}

/** The owner's, for every project. */
export const ownerPlaces = (
  kind: Exclude<PlaceKind, "hooks">,
  owner: string,
  userHome: string,
): Place[] => [
  {
    path: join(owner, kind),
    base: owner,
    level: "owner",
    label: "Workstation",
  },
  {
    path: join(userHome, ".agents", kind),
    base: userHome,
    level: "home",
    label: "Agents",
  },
];
