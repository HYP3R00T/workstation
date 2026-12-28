// The JSON files in a studio's data folder.
import { relative, resolve, sep } from "node:path";

/** In a studio's data folder: the days it told of with `ctx.dates`. */
export const STUDIO_DATES = ".dates.json";

/** A file in a studio's data folder; a name that climbs out of it is refused. */
export function dataPath(folder: string, name: string): string {
  const path = resolve(folder, name.endsWith(".json") ? name : `${name}.json`);
  const inside = relative(folder, path);
  if (inside === "" || inside.startsWith("..") || inside.includes(`..${sep}`))
    throw new Error(`${name} is outside the studio's data folder.`);
  return path;
}
