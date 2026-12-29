// A studio's project works in the studio's folder. When the studio is found in another place, such as a copy in a
// repository that took over from a removed one, its agents still work in the old one: this says where they would go. It
// changes what they may edit, so it waits for the owner's yes, beside the studio's switch.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project, StudioMove } from "@workstation/protocol";
import { realSync, within } from "../../../safety/fence/guard.ts";
import { whyNever } from "../../../safety/fence/reach.ts";
import { startsIn } from "../../../safety/fence/starts.ts";
import type { Asks } from "../exchange/asks.ts";

const idIn = (folder: string): unknown => {
  try {
    return JSON.parse(readFileSync(join(folder, "studio.json"), "utf8")).id;
  } catch {
    return undefined;
  }
};

/**
 * Undefined while its project has the studio's folder, or has none of its earlier ones: then the owner chose its folders.
 * The new place is the studio's own folder, or the one round it that the studio itself asks to change.
 */
export function moveOf(
  { id, folder }: { id: string; folder: string },
  project: Project | undefined,
  asks: Asks,
): StudioMove | undefined {
  if (project === undefined || project.folders.includes(folder))
    return undefined;
  const here = realSync(folder);
  if (project.folders.some((path) => within(here, realSync(path))))
    return undefined;
  const from = project.folders.filter(
    (path) => !existsSync(path) || idIn(path) === id,
  );
  if (from.length === 0) return undefined;
  const [round] = asks.folders
    .filter(({ path, write }) => write && within(here, realSync(path)))
    .map(({ path }) => realSync(path))
    .filter((path) => whyNever(path) === undefined)
    .sort((a, b) => b.length - a.length);
  const to = round ?? here;
  return { from, to, ...(startsIn(to) ? { starts: true as const } : {}) };
}
