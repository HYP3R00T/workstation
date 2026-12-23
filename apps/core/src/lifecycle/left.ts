// What the app's last switch left behind (left.json, beside its versions): the version from before, the backup made then
// and the desktop app. It is there before the switch begins, so a switch that is cut off, as by a power cut, still has its
// way back.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { type App, packageIn, readJson, versionAt } from "../storage/app.ts";
import { flush } from "../storage/flush.ts";
import { writePrivateFile } from "../storage/home.ts";
import { finishPoint, point } from "./app.ts";
import type { Marks } from "./marks.ts";

export type Left = {
  /** The version that was left. */
  commit: string;
  backup: string;
  desktop?: string | undefined;
  /** The one from before this, until the new version runs: a switch that fails goes back to that. */
  former?: Left | undefined;
  /** The version that runs is on trial (trial.ts). */
  trial?: Trial | undefined;
};

/** What a trial knows of the time before it. */
export type Trial = {
  /** The version that is tried. */
  commit: string;
  startedAt: string;
  /** How the data was stored, and the newest entry in the conversation store. */
  marks: Marks;
  newest: number;
  /** What going back leads to: what was left before, and the version from before then. */
  former?: Left | undefined;
  before?: string | undefined;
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
  left === undefined
    ? []
    : [left, ...allLeft(left.former), ...allLeft(left.trial?.former)];

const folderOf = (app: App, commit: string) =>
  join(app.versions, commit.slice(0, 12));

/** The trial that runs. */
export function trialOf(app: App): Trial | undefined {
  const trial = leftOf(app)?.trial;
  return trial?.commit === versionAt(app, "current")?.commit
    ? trial
    : undefined;
}

/**
 * What a trial that is over wrote down goes, and the ways back are what they were before it. The links first: cut off in
 * between, the rest is done by what comes next.
 */
export async function forgetTrial(app: App): Promise<void> {
  const trial = leftOf(app)?.trial;
  const now = versionAt(app, "current");
  if (trial === undefined || now === undefined) return;
  const before = trial.before && folderOf(app, trial.before);
  await point(
    app,
    now.folder,
    before && packageIn(before) !== undefined ? before : undefined,
  );
  await keepLeft(app, trial.former);
}

/**
 * After a switch that was cut off, before anything else moves the app: the links lead where they were meant to
 * (`finishPoint`), and when the version that was to be left is still the one that runs, nothing was left. A trial that
 * is over is forgotten by itself (`forgetTrial`).
 */
export async function finishSwitch(app: App, again = false): Promise<void> {
  await finishPoint(app, again);
  const left = leftOf(app);
  if (
    left?.former !== undefined &&
    left.trial === undefined &&
    left.commit === versionAt(app, "current")?.commit
  )
    await keepLeft(app, left.former);
}
