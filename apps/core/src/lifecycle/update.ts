// Moving the installed app (storage/app.ts) to another version, apart from Core, which it stops. An update:
//
//   1. Fetches a finished commit of the source into the app's own repository and lays it out in a folder for the build.
//   2. Installs its packages, builds the page and makes the package (pack/pack.ts), then tries that: a Core of it on an
//      empty home must answer and serve every file of the page. What runs stays as it is until all of this worked.
//   3. Stops Core gracefully, makes a full backup, points `current` at the new version and starts it.
//   4. If it is not healthy: points back, puts the backup in place and starts the version from before.
//   5. Builds the desktop app of the same commit, if one is installed (desktop-build.ts).
//
// A release is already made, so its package is fetched and tried in place of steps 1 and 2 (release-update.ts).
//
// Most of steps 1 and 2 is in make.ts. A version the owner only tries comes the same way (trial.ts).
//
// Going back needs none of that: the versions from before are still there. It works also when Core does not.
import {
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import {
  type App,
  appAt,
  CODE,
  nameOf,
  packageIn,
  versionAt,
  versionOf,
} from "../storage/app.ts";
import { dataUserHome, type Home } from "../storage/home.ts";
import { finished, noUpdate } from "../worktrees/finished.ts";
import { isApp, point, startApp, writeCommand } from "./app.ts";
import { makeBackup } from "./backup.ts";
import { inRepository } from "./build.ts";
import { installedDesktop, matchDesktop, type Report } from "./desktop.ts";
import { bringDesktop } from "./desktop-build.ts";
import {
  allLeft,
  finishSwitch,
  forgetTrial,
  keepLeft,
  type Left,
  leftOf,
  trialOf,
} from "./left.ts";
import { flushVersion, makeVersion, prepareApp, tryOut } from "./make.ts";
import { finishRestore, prepareRestore, type Restored } from "./restore.ts";
import { sourceVersion } from "./source-version.ts";
import {
  dataFolderOf,
  fenceFor,
  type Outcome,
  type Running,
  runningCore,
  stopCore,
  tail,
} from "./swap.ts";
import { beginTrial, heldByTrial, planTrial, wayBack } from "./trial.ts";

const KEEP = 3;

/** Removes old versions, never the one that runs or the one to go back to. */
function prune(app: App, keep: Set<string | undefined>): void {
  const old = readdirSync(app.versions)
    .map((name) => join(app.versions, name))
    .filter((folder) => !keep.has(folder))
    .sort((a, b) =>
      (packageIn(b)?.builtAt ?? "").localeCompare(packageIn(a)?.builtAt ?? ""),
    );
  const kept = [...keep].filter((folder) => folder !== undefined).length;
  for (const folder of old.slice(Math.max(0, KEEP - kept)))
    rmSync(folder, { recursive: true, force: true });
}

type Move = {
  home: Home;
  app: App;
  /** The Core that runs, when it is the app's. */
  core: Running | undefined;
  from: string | undefined;
  to: string;
  /** Going back starts Core also when none ran, and does not wait for a backup that cannot be made. */
  back: boolean;
  /** Going back with the data from before too: that backup. */
  data?: string | undefined;
  /** The owner tries `to`. */
  trial: boolean;
};

/** Points the app at another version, with a backup to go back to, and has Core run from it. */
async function move(work: Move): Promise<{ problem?: string; said: string }> {
  const { home, app, core, from, to, back } = work;
  if (core === undefined) await finishRestore(home);
  const commit = from === undefined ? undefined : packageIn(from)?.commit;
  const env = core?.env ?? process.env;
  const before = versionAt(app, "previous")?.folder;
  const former = leftOf(app);
  const data = await dataFolderOf(home, core, dataUserHome(home));
  // Checked and unpacked before anything stops.
  let then: Awaited<ReturnType<typeof prepareRestore>> | undefined;
  if (work.data !== undefined)
    try {
      then = await prepareRestore(work.data, home, data);
    } catch (error) {
      return {
        problem: `The backup from then cannot be used: ${tail(error)}`,
        said: "Nothing changed.",
      };
    }
  if (core !== undefined) await stopCore(core);
  /** Before the new version was started: what ran goes on. */
  const stay = async (problem: string) => {
    await then?.drop();
    const again = core && (await startApp(home, env, core));
    return {
      problem,
      said: again === undefined ? "Nothing changed." : `Core: ${again}`,
    };
  };
  try {
    await finishRestore(home);
  } catch (error) {
    return stay(
      `A restore that was cut off could not be finished: ${tail(error)}`,
    );
  }
  let backup: string | undefined;
  let trial: Left["trial"];
  try {
    // The first time there may be nothing yet.
    if (existsSync(data.root))
      backup = await makeBackup({
        ...{ home, data, into: join(home.root, "backups") },
        ...{ kind: "update", keep: KEEP },
        spare: allLeft(former).map((one) => one.backup),
      });
    if (work.trial)
      trial = beginTrial(
        packageIn(to)?.commit ?? "",
        data,
        former,
        before && packageIn(before)?.commit,
      );
  } catch (error) {
    if (!back) return stay(`The backup failed: ${tail(error)}`);
  }
  const left: Left | undefined =
    !back && backup !== undefined && commit !== undefined
      ? { commit, backup, desktop: installedDesktop(home)?.version, trial }
      : undefined;
  if (work.trial && left === undefined)
    return stay("There is no data yet: start Workstation once first.");
  let restored: Restored | undefined;
  try {
    // The data before the version: cut off in between, going back with the data is still what comes next.
    restored = await then?.swap();
    if (left !== undefined)
      await keepLeft(app, {
        ...left,
        former: former && { ...former, former: undefined },
      });
    await point(app, to, from, back);
  } catch (error) {
    if (from !== undefined)
      await point(app, from, before, true).catch(() => {});
    if (left !== undefined) await keepLeft(app, former).catch(() => {});
    await restored?.revert();
    return stay(`The switch failed: ${tail(error)}`);
  }
  /** The new version runs, so nothing goes back to the one before that any more. */
  const settled = async () => {
    // The trial is over.
    if (back && former?.trial !== undefined)
      return forgetTrial(app).catch(() => {});
    // Without it there is one more to choose from, which does no harm.
    const now = left ?? (former?.former && { ...former, former: undefined });
    if (now !== undefined) await keepLeft(app, now).catch(() => {});
  };
  if (core === undefined && !back && !work.trial) {
    await settled();
    return { said: "" };
  }
  const problem = await startApp(home, env, core);
  if (problem === undefined) {
    await settled();
    return {
      said: [
        restored && `What was written since is in ${restored.before}.`,
        backup && `Backup: ${backup}.`,
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
  const bad = runningCore(home);
  if (bad !== undefined) await stopCore(bad);
  if (from === undefined) return { problem, said: "" };
  let written = "";
  // The older data first, the newer last: cut off in between, the newer version has the older data, never the other way.
  if (restored === undefined && backup !== undefined)
    try {
      const ready = await prepareRestore(backup, home, data);
      written = ` What it had written is in ${(await ready.swap()).before}.`;
    } catch (error) {
      written = ` The backup ${backup} could not be put back: ${tail(error)}`;
    }
  await point(app, from, before, true);
  if (left !== undefined) await keepLeft(app, former);
  await restored?.revert();
  if (core === undefined)
    return { problem, said: `Nothing changed.${written}` };
  const again = await startApp(home, env, bad ?? core);
  return {
    problem,
    said: `${again === undefined ? "The version from before runs again." : `The version from before is not healthy either: ${again}`}${written}`,
  };
}

const short = (commit: string) => commit.slice(0, 7);

type Settling = Partial<Pick<Move, "back" | "data" | "trial">> & {
  report?: Report;
};

/** Moves the app to a version that is there, and says how it went. */
async function settle(
  home: Home,
  app: App,
  to: string,
  { back = false, trial = false, data, report = () => {} }: Settling = {},
): Promise<Outcome> {
  const from = versionAt(app, "current");
  const about = packageIn(to);
  const next = about?.commit ?? "";
  const name = about === undefined ? "" : nameOf(about);
  const steps = { ...(from && { from: from.commit }), to: next };
  const core = runningCore(home);
  const what = `${back ? "Back to" : trial ? "Trying" : "Updated to"} ${name}`;
  // Going back from a trial ends what is known of it.
  const known = allLeft(leftOf(app));
  if (core !== undefined && !isApp(core, home)) {
    // It would go on with the data, so that has to stay as it is, and a trial goes on until it can end whole.
    if (trial || data !== undefined || trialOf(app) !== undefined)
      return {
        ...{ ok: false, step: "start", ...steps },
        detail: `Workstation runs from ${core.cwd}. Stop it there first.`,
      };
    await point(app, to, from?.folder, back);
    return {
      ...{ ok: true, step: "done", ...steps },
      detail: `${what}. Workstation still runs from ${core.cwd}: stop it there, then: workstation start`,
    };
  }
  const { problem, said } = await move({
    ...{ home, app, core, from: from?.folder, to, back, data, trial },
  });
  if (problem !== undefined)
    return {
      ...{ ok: false, step: "health", reverted: true, ...steps },
      detail: `${name} does not run here. ${problem} ${said}${
        back && data === undefined
          ? " If your data is too new for it, take the data from then too: workstation back --data"
          : ""
      }`,
    };
  const desktop = await matchDesktop(
    home,
    report,
    known.find(({ commit }) => commit === next)?.desktop,
  );
  // Also what `back` leads to now, and what it will lead to after a trial.
  const older = leftOf(app)?.trial?.before;
  prune(
    app,
    new Set([
      ...[to, from?.folder, versionAt(app, "previous")?.folder],
      older && versionOf(app, older),
    ]),
  );
  const start =
    core === undefined && !back && !trial ? " Start it: workstation start" : "";
  const choose =
    trial && "When you know: workstation keep, or workstation back.";
  return {
    ...{ ok: true, step: "done", ...steps },
    detail: [`${what}.${start}`, said, desktop, choose]
      .filter(Boolean)
      .join(" "),
  };
}

/**
 * Goes back to the version from before, which is still there. Data that a newer version wrote stays, unless
 * `withData`: then it is what it was when that version was left, and what is there now is kept beside it. From a trial
 * that stores data in another way it always goes back with the data.
 */
export async function goBack(home: Home, asked = false): Promise<Outcome> {
  const app = appAt(home.app);
  await finishSwitch(app, true);
  if (leftOf(app)?.trial !== undefined && trialOf(app) === undefined)
    return endedTrial(home, app);
  const withData = asked || (await wayBack(home))?.data === true;
  const to = versionAt(app, "previous");
  if (to === undefined)
    return {
      ok: false,
      step: "start",
      detail: "There is no version from before.",
    };
  const data = allLeft(leftOf(app)).find(
    ({ commit, backup }) => commit === to.commit && existsSync(backup),
  )?.backup;
  if (withData && data === undefined)
    return {
      ok: false,
      step: "start",
      detail: "There is no backup from then.",
    };
  return settle(home, app, to.folder, {
    back: true,
    data: withData ? data : undefined,
  });
}

/** The way back from a trial, or the way into one, was cut off after the version from before was there again. */
async function endedTrial(home: Home, app: App): Promise<Outcome> {
  await forgetTrial(app);
  const now = versionAt(app, "current");
  const problem =
    runningCore(home) === undefined ? await startApp(home) : undefined;
  return problem === undefined
    ? { ok: true, step: "done", detail: `Back to ${now ? nameOf(now) : ""}.` }
    : { ok: false, step: "health", detail: problem };
}

/** No other version comes while one is on trial; what one that is over left behind goes. */
async function noTrial(app: App): Promise<Outcome | undefined> {
  await finishSwitch(app);
  const held = heldByTrial(app);
  if (held !== undefined) return { ok: false, step: "start", detail: held };
  await forgetTrial(app);
  return undefined;
}

/** Installs the package in `from`, which came as one file, and tries it first. */
export async function installPackage(
  home: Home,
  from: string,
  report: Report = () => {},
): Promise<Outcome> {
  const about = packageIn(from);
  if (about === undefined) throw new Error(`${from} is no package.`);
  if (about.platform !== process.platform || about.arch !== process.arch)
    throw new Error("That package is for another kind of computer.");
  await fenceFor(home);
  const app = appAt(home.app);
  // A beta and the stable version made of it have one commit, so a release goes by its version.
  const folder = join(
    app.versions,
    (!about.release && about.commit.slice(0, 12)) || about.version,
  );
  if (versionAt(app, "current")?.folder === folder)
    return { ok: true, step: "start", detail: "It is installed." };
  const held = await noTrial(app);
  if (held !== undefined) return held;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(app.build, { recursive: true, mode: 0o700 });
  mkdirSync(app.versions, { recursive: true, mode: 0o700 });
  report("copy");
  cpSync(from, folder, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  report("try");
  const problem = await tryOut(app, folder);
  if (problem !== undefined) {
    rmSync(folder, { recursive: true, force: true });
    return { ok: false, step: "build", detail: problem };
  }
  await flushVersion(app, folder);
  await writeCommand(home);
  report("move");
  return settle(home, app, folder, { report });
}

/**
 * Moves the app to `want`, a commit or branch of its source; the newest finished work unless given. Without an app this
 * installs it, from `source`. Without a running Core it is only made ready.
 */
export async function update(
  home: Home,
  want?: string,
  source = CODE,
  report: Report = () => {},
): Promise<Outcome> {
  return withDesktop(home, report, updateCore(home, want, source, report));
}

/** Moves the app to `want` for the owner to try, with all it takes to go back (trial.ts). */
export async function tryVersion(
  home: Home,
  want?: string,
  report: Report = () => {},
): Promise<Outcome> {
  const { commit } = await planTrial(home, want);
  return withDesktop(
    home,
    report,
    updateCore(home, commit, CODE, report, true),
  );
}

async function withDesktop(
  home: Home,
  report: Report,
  core: Promise<Outcome>,
): Promise<Outcome> {
  const outcome = await core;
  if (!outcome.ok) return outcome;
  // Last, and also when Core was new already: without it Core is as good, and the next update tries again.
  const desktop = await bringDesktop(home, report);
  return desktop === undefined
    ? outcome
    : { ...outcome, detail: `${outcome.detail} ${desktop}` };
}

async function updateCore(
  home: Home,
  want: string | undefined,
  source: string,
  report: Report,
  trial = false,
): Promise<Outcome> {
  await fenceFor(home);
  const [app, about] = await prepareApp(home, source);
  const held = await noTrial(app);
  if (held !== undefined) return held;
  const current = versionAt(app, "current");
  const now = current?.commit;
  const target = await finished(about.source, want ?? about.branch, now);
  // A release is not what its commit makes here (providers/host.ts), so that is built also when nothing is newer.
  const again = current?.release === true && target.commit === now;
  if (want === undefined && !target.newer && !again)
    return { ok: true, step: "start", detail: noUpdate(target) };
  try {
    inRepository(app, [
      ...["fetch", "--quiet", "--no-tags", "--prune", about.source],
      ...["+refs/heads/*:refs/heads/*", "+refs/remotes/*:refs/remotes/*"],
    ]);
  } catch (error) {
    return { ok: false, step: "fetch", detail: tail(error) };
  }
  let to: string;
  try {
    to = inRepository(app, [
      ...["rev-parse", "--verify", "--quiet", "--end-of-options"],
      `${target.commit}^{commit}`,
    ]);
  } catch {
    return {
      ...{ ok: false, step: "start" },
      detail: `${about.source} has no finished commit ${target.commit}.`,
    };
  }
  if (to === now && !again)
    return { ok: true, step: "start", detail: "Already up to date." };
  let folder: string;
  try {
    report("build");
    const version = await sourceVersion(about.source, to);
    folder = await makeVersion(app, to, report, version);
  } catch (error) {
    return {
      ...{ ok: false, step: "build", ...(now && { from: now }), to },
      detail: `${short(to)} could not be made ready, so nothing changed:\n${tail(error)}`,
    };
  }
  await writeCommand(home);
  report("move");
  return settle(home, app, folder, { report, trial });
}
