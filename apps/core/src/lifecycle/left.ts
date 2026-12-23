// What the app's last switch left behind (left.json, beside its versions): the version from before, the backup made then
// and the desktop app. It is there before the switch begins, so a switch that is cut off, as by a power cut, still has its
// way back.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { type App, packageIn, readJson, versionAt } from "../storage/app.ts";
import { writePrivateFile } from "../storage/home.ts";

export type Left = {
  /** The version that was left. */
  commit: string;
  backup: string;
  desktop?: string | undefined;
  /** The one from before this, until the new version runs: a switch that fails goes back to that. */
  former?: Left | undefined;
};

const fileOf = (app: App) => join(app.root, "left.json");

export const leftOf = (app: App): Left | undefined =>
  readJson<Left>(fileOf(app));

export async function keepLeft(
  app: App,
  left: Left | undefined,
): Promise<void> {
  if (left === undefined) rmSync(fileOf(app), { force: true });
  else await writePrivateFile(fileOf(app), `${JSON.stringify(left)}\n`);
}

/** What was left, newest first. */
export const allLeft = (left: Left | undefined): Left[] =>
  left === undefined ? [] : [left, ...allLeft(left.former)];

/**
 * The version from before. A switch that was cut off between its two links has both lead to one version: then what was
 * left says which it is.
 */
export function beforeOf(app: App): ReturnType<typeof versionAt> {
  const now = versionAt(app, "current");
  const before = versionAt(app, "previous");
  if (before?.folder !== now?.folder) return before;
  const commit = allLeft(leftOf(app)).find(
    (one) => one.commit !== now?.commit,
  )?.commit;
  if (commit === undefined) return undefined;
  const folder = join(app.versions, commit.slice(0, 12));
  const about = packageIn(folder);
  return about && { folder, ...about };
}
