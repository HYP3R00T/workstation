// What the app's last switch left behind (left.json, beside its versions): the version from before, the backup made then
// and the desktop app. It is there before the switch begins, so a switch that is cut off, as by a power cut, still has its
// way back.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { type App, readJson, versionAt } from "../../base/storage/app.ts";
import { flush } from "../../base/storage/flush.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { finishPoint } from "./app.ts";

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
  await flush(app.root);
}

/** What was left, newest first. */
export const allLeft = (left: Left | undefined): Left[] =>
  left === undefined ? [] : [left, ...allLeft(left.former)];

/**
 * After a switch that was cut off, before anything else moves the app: the links lead where they were meant to
 * (`finishPoint`), and when the version that was to be left is still the one that runs, nothing was left.
 */
export async function finishSwitch(app: App, again = false): Promise<void> {
  await finishPoint(app, again);
  const left = leftOf(app);
  if (
    left?.former !== undefined &&
    left.commit === versionAt(app, "current")?.commit
  )
    await keepLeft(app, left.former);
}
