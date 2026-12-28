// Finding studios: a folder with a studio.json, in each folder Core looks in or one level down. One the owner removed is
// left out by its folder, not its id, so that the same studio kept elsewhere is found in its place.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { StudioList } from "@workstation/protocol";
import { type FoundStudio, readStudio } from "../manifest.ts";

export type Look = {
  found: readonly FoundStudio[];
  /** The studios the person took off the list, which are still where they were. */
  removed: readonly { folder: string; id: string; name: string }[];
} & Pick<StudioList, "places" | "doubles">;

/** Every studio in `parents`: each may be a studio itself, or hold studio folders. The first of an ID wins. */
export async function findStudios(
  parents: readonly string[],
  removed: readonly string[],
): Promise<Look> {
  const found = new Map<string, FoundStudio>();
  const doubles = new Map<string, Look["doubles"][number]>();
  const places: Look["places"] = [];
  for (const parent of parents) {
    const names = await readdir(parent).catch(() => undefined);
    let studios = 0;
    for (const folder of [
      parent,
      ...(names ?? []).sort().map((name) => join(parent, name)),
    ]) {
      if (removed.includes(folder)) continue;
      const studio = await readStudio(folder);
      if (studio === undefined) continue;
      studios += 1;
      const key = studio.manifest?.id ?? folder;
      const used = found.get(key);
      if (used === undefined) found.set(key, studio);
      else if (used.folder !== folder)
        doubles.set(folder, {
          folder,
          name: studio.manifest?.name ?? key,
          used: used.folder,
        });
    }
    places.push({ folder: parent, studios, exists: names !== undefined });
  }
  const off = await Promise.all(
    removed.map(async (folder) => {
      const manifest = (await readStudio(folder))?.manifest;
      return manifest === undefined
        ? []
        : [{ folder, id: manifest.id, name: manifest.name }];
    }),
  );
  return {
    found: [...found.values()],
    doubles: [...doubles.values()],
    places,
    removed: off.flat(),
  };
}
