// Trying a version: the owner has the app move to a branch or commit, and then keeps it or goes back. Moving is update.ts,
// as for any version; here is what a trial adds: what it would bring, what is written down when it begins (left.ts), and
// what going back would cost.
//
// A trial is only where the owner's data is. When the version tried stores it in another way (marks.ts), going back takes
// the backup from before, and what was written since is set aside. Otherwise the older version goes on with everything.
import { homedir } from "node:os";
import {
  type App,
  type AppAbout,
  appAt,
  packageIn,
  readJson,
  versionAt,
} from "../storage/app.ts";
import { dataUserHome, type Home } from "../storage/home.ts";
import {
  ALLOWS,
  type Finished,
  finished,
  SILENT,
} from "../worktrees/finished.ts";
import { isApp } from "./app.ts";
import {
  finishSwitch,
  keepLeft,
  type Left,
  leftOf,
  type Trial,
  trialOf,
} from "./left.ts";
import { changed, marksOf, newestIn, writtenSince } from "./marks.ts";
import {
  dataFolderOf,
  fenceFor,
  git,
  type Outcome,
  runningCore,
} from "./swap.ts";

/** This file: a version without it could not say that it is on trial, nor end that. */
const ITSELF = "apps/core/src/lifecycle/trial.ts";

const short = (commit: string) => commit.slice(0, 7);

export type Plan = Finished & {
  /** There is work in the folder that is in no commit. */
  uncommitted: boolean;
};

/** What trying `want` would bring: a branch or commit of the app's source, or what is checked out there. */
export async function planTrial(home: Home, want?: string): Promise<Plan> {
  await fenceFor(home);
  const app = appAt(home.app);
  const now = versionAt(app, "current");
  const about = readJson<AppAbout>(app.about);
  if (now === undefined) throw new Error("Workstation is not installed.");
  if (about === undefined)
    throw new Error("There is no folder of source to try a version from.");
  const held = heldByTrial(app);
  if (held !== undefined) throw new Error(held);
  const core = runningCore(home);
  if (core !== undefined && !isApp(core, home))
    throw new Error(`Workstation runs from ${core.cwd}. Stop it there first.`);
  const { source } = about;
  const branch = want ?? git(source, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const found = await finished(source, branch, now.commit);
  if (found.commit === now.commit)
    throw new Error(`${short(now.commit)} is what runs now.`);
  try {
    git(source, ["cat-file", "-e", `${found.commit}:${ITSELF}`]);
  } catch {
    throw new Error(
      `${short(found.commit)} is from before versions could be tried, so it could not bring you back. Merge ${short(now.commit)} into it and try that, or look at it beside this one: workstation preview --core <folder>`,
    );
  }
  return {
    ...found,
    uncommitted: git(source, ["status", "--porcelain"]) !== "",
  };
}

/** What the owner reads before a trial: first what it newly allows, all of it, as an update's card says it. */
export function trialText(plan: Plan): string {
  const changes = (many: number) => `${many} change${many === 1 ? "" : "s"}`;
  const { subjects } = plan;
  // Agents write these, so nothing in them may move the cursor.
  const list = (lines: readonly string[]) =>
    lines.map((line) => `  ${line.replace(/\p{Cc}/gu, " ")}`);
  const part = (title: string, lines: readonly string[]) =>
    lines.length === 0 ? [] : [title, ...list(lines)];
  return [
    `${plan.branch}, ${short(plan.commit)}: ${changes(subjects.length)} to what runs now.`,
    ...part(ALLOWS, plan.allows),
    ...part(SILENT, plan.silent),
    ...part("All changes:", subjects.slice(0, 10)),
    ...(subjects.length > 10 ? [`  and ${subjects.length - 10} more`] : []),
    ...(plan.lacks
      ? [`${changes(plan.lacks)} that run now are not in it.`]
      : []),
    ...(plan.uncommitted ? ["What is not committed is left out."] : []),
    "It is built first, for some minutes. Then your data is backed up and Workstation restarts: running answers get 90 seconds, and longer ones go on after it.",
  ].join("\n");
}

/** What is written down when a trial begins, while no Core runs. */
export const beginTrial = (
  commit: string,
  data: Parameters<typeof marksOf>[0],
  former: Left | undefined,
  before: string | undefined,
): Trial => ({
  ...{ commit, startedAt: new Date().toISOString() },
  ...{ marks: marksOf(data), newest: newestIn(data), former, before },
});

/** Why the app cannot move to another version now. */
export function heldByTrial(app: App): string | undefined {
  const trial = trialOf(app);
  return (
    trial &&
    `A trial of ${short(trial.commit)} is running. First: workstation keep, or workstation back`
  );
}

export type WayBack = {
  /** The version it goes back to. */
  to: string;
  /** The data from before comes back too: it is stored in another way since. */
  data: boolean;
  /** How many messages the owner wrote since; not known when even that is kept in another way. */
  messages: number | undefined;
  /** Where what was written since is set aside; the time follows. */
  aside: string;
};

/** What going back from the trial that runs would do. Also while Core runs. */
export async function wayBack(home: Home): Promise<WayBack | undefined> {
  const app = appAt(home.app);
  const trial = trialOf(app);
  const left = leftOf(app);
  if (trial === undefined || left === undefined) return undefined;
  const data = await dataFolderOf(home, runningCore(home), dataUserHome(home));
  return {
    to: left.commit,
    data: changed(trial.marks, marksOf(data)),
    messages: writtenSince(data, trial.newest),
    aside: `${data.root}-before-restore-`,
  };
}

/** What going back would do with what was written since, for the owner. */
export function asideText({ data, messages, aside }: WayBack): string {
  if (!data) return "Everything you wrote since stays.";
  const what =
    messages === undefined
      ? "What you wrote since is"
      : messages === 0
        ? "You wrote no message since. What else changed is"
        : messages === 1
          ? "The 1 message you wrote since, and the answer to it, are"
          : `The ${messages} messages you wrote since, and what was answered, are`;
  return `The data from before the trial comes back. ${what} set aside in ${aside.replace(homedir(), "~")}<time>.`;
}

/** Makes the version on trial the one that is installed. The one from before stays, for `workstation back`. */
export async function keepTrial(home: Home): Promise<Outcome> {
  const app = appAt(home.app);
  await finishSwitch(app);
  const trial = trialOf(app);
  const left = leftOf(app);
  if (trial === undefined || left === undefined)
    return { ok: false, step: "start", detail: "No trial is running." };
  await keepLeft(app, { ...left, trial: undefined });
  const about = readJson<AppAbout>(app.about);
  const { newer, lacks } = about
    ? await finished(about.source, about.branch, trial.commit).catch(() => ({
        ...{ newer: true, lacks: 0 },
      }))
    : { newer: true, lacks: 0 };
  return {
    ...{ ok: true, step: "done", to: trial.commit },
    detail: `${short(trial.commit)} is installed.${newer || lacks === 0 ? "" : ` ${about?.branch} does not have it yet, so updates wait until it does.`}`,
  };
}
