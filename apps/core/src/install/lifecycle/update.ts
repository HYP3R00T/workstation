// Moving the installed app (base/storage/app.ts) to another version, apart from Core, which it stops. An update:
//
//   1. Fetches a finished commit of the source into the app's own repository and lays it out in a folder for the build.
//   2. Installs its packages, builds the page and makes the package (install/pack/pack.ts), then tries that: a Core of it on an
//      empty home must answer and serve every file of the page. What runs stays as it is until all of this worked.
//   3. Gets the desktop app that the new version names, if one is installed, and leaves it beside the one that opens.
//   4. Stops Core gracefully, makes a full backup, points `current` at the new version and starts it.
//   5. If it is not healthy: points back, puts the backup in place and starts the version from before.
//   6. Points to the desktop app too. A version from the source names none yet: its app is built now (desktop-build.ts).
//   7. Removes every version but the one that runs and the one from before.
//
// A release is already made, so its package is fetched and tried in place of steps 1 and 2 (release-update.ts).
//
// Most of steps 1 and 2 is in make.ts.
//
// Going back needs none of that: the versions from before are still there. It works also when Core does not.
import { constants, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import {
  type App,
  appAt,
  CODE,
  nameOf,
  packageIn,
  versionAt,
} from "../../base/storage/app.ts";
import { dataUserHome, type Home } from "../../base/storage/home.ts";
import { finished, noUpdate } from "../../computer/worktrees/finished.ts";
import { isApp, point, startApp, writeCommand } from "./app.ts";
import { makeBackup } from "./backup.ts";
import { inRepository } from "./build.ts";
import {
  installedDesktop,
  matchDesktop,
  prepareDesktop,
  pruneDesktop,
  type Report,
} from "./desktop.ts";
import { bringDesktop } from "./desktop-build.ts";
import { allLeft, finishSwitch, keepLeft, type Left, leftOf } from "./left.ts";
import { flushVersion, makeVersion, prepareApp, tryOut } from "./make.ts";
import { finishRestore, prepareRestore, type Restored } from "./restore.ts";
import {
  dataFolderOf,
  fenceFor,
  isInUse,
  type Outcome,
  type Running,
  runningCore,
  stopCore,
  tail,
} from "./swap.ts";

/** How many backups made for updates stay. */
const BACKUPS = 3;

/**
 * Removes every version but the one that runs and the one `workstation back` returns to, with what tries that failed or
 * were cut off left, and the desktop apps in the same way. One that a program still runs from goes at a later update.
 */
function prune(home: Home, app: App): void {
  const keep = [versionAt(app, "current"), versionAt(app, "previous")];
  // What the notes of the last switch name is one of the two. Were it not, it still is a way back.
  const left = allLeft(leftOf(app))
    .map(({ commit }) => commit)
    .filter((commit) => !keep.some((version) => version?.commit === commit));
  for (const name of readdirSync(app.versions)) {
    const folder = join(app.versions, name);
    const commit = packageIn(folder)?.commit;
    if (keep.some((version) => version?.folder === folder)) continue;
    if (commit !== undefined && left.includes(commit)) continue;
    if (!isInUse(folder)) rmSync(folder, { recursive: true, force: true });
  }
  pruneDesktop(home);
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
  try {
    // The first time there may be nothing yet.
    if (existsSync(data.root))
      backup = await makeBackup({
        ...{ home, data, into: join(home.root, "backups") },
        ...{ kind: "update", keep: BACKUPS },
        spare: allLeft(former).map((one) => one.backup),
      });
  } catch (error) {
    if (!back) return stay(`The backup failed: ${tail(error)}`);
  }
  const left: Left | undefined =
    !back && backup !== undefined && commit !== undefined
      ? { commit, backup, desktop: installedDesktop(home)?.version }
      : undefined;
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
    // Without it there is one more to choose from, which does no harm.
    const now = left ?? (former?.former && { ...former, former: undefined });
    if (now !== undefined) await keepLeft(app, now).catch(() => {});
  };
  if (core === undefined && !back) {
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

type Settling = Partial<Pick<Move, "back" | "data">> & {
  report?: Report;
};

/** Moves the app to a version that is there, and says how it went. */
async function settle(
  home: Home,
  app: App,
  to: string,
  { back = false, data, report = () => {} }: Settling = {},
): Promise<Outcome> {
  const from = versionAt(app, "current");
  const about = packageIn(to);
  const next = about?.commit ?? "";
  const name = about === undefined ? "" : nameOf(about);
  const steps = { ...(from && { from: from.commit }), to: next };
  const core = runningCore(home);
  const what = `${back ? "Back to" : "Updated to"} ${name}`;
  const known = allLeft(leftOf(app));
  if (core !== undefined && !isApp(core, home)) {
    // It would go on with the data, so that has to stay as it is.
    if (data !== undefined)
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
  const missing = back
    ? undefined
    : await prepareDesktop(home, about?.desktop, report);
  const { problem, said } = await move({
    ...{ home, app, core, from: from?.folder, to, back, data },
  });
  if (problem !== undefined) {
    // One that was built here stays until an update works: trying it again needs no new build.
    if (about?.release === true) prune(home, app);
    return {
      ...{ ok: false, step: "health", reverted: true, ...steps },
      detail: `${name} does not run here. ${problem} ${said}${
        back && data === undefined
          ? " If your data is too new for it, take the data from then too: workstation back --data"
          : ""
      }`,
    };
  }
  const desktop =
    missing ??
    (await matchDesktop(
      home,
      report,
      known.find(({ commit }) => commit === next)?.desktop,
    ));
  prune(home, app);
  const start =
    core === undefined && !back ? " Start it: workstation start" : "";
  return {
    ...{ ok: true, step: "done", ...steps },
    detail: [`${what}.${start}`, said, desktop].filter(Boolean).join(" "),
  };
}

/**
 * Goes back to the version from before, which is still there. Data that a newer version wrote stays, unless
 * `withData`: then it is what it was when that version was left, and what is there now is kept beside it.
 */
export async function goBack(home: Home, withData = false): Promise<Outcome> {
  const app = appAt(home.app);
  await finishSwitch(app, true);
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
  // A dev version and the stable one made of it have one commit, so a release goes by its version.
  const folder = join(
    app.versions,
    (!about.release && about.commit.slice(0, 12)) || about.version,
  );
  if (versionAt(app, "current")?.folder === folder)
    return { ok: true, step: "start", detail: "It is installed." };
  await finishSwitch(app);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(app.build, { recursive: true, mode: 0o700 });
  mkdirSync(app.versions, { recursive: true, mode: 0o700 });
  report("copy");
  // Not cpSync: without a filter it leaves `mode` out, and writes all of it (nodejs/node#68121).
  await cp(from, folder, {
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
): Promise<Outcome> {
  await fenceFor(home);
  const [app, about] = await prepareApp(home, source);
  await finishSwitch(app);
  const current = versionAt(app, "current");
  const now = current?.commit;
  const target = await finished(about.source, want ?? about.branch, now);
  // A release is not what its commit makes here (models/providers/host.ts), so that is built also when nothing is newer.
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
    folder = await makeVersion(app, to, report);
  } catch (error) {
    return {
      ...{ ok: false, step: "build", ...(now && { from: now }), to },
      detail: `${short(to)} could not be made ready, so nothing changed:\n${tail(error)}`,
    };
  }
  await writeCommand(home);
  report("move");
  return settle(home, app, folder, { report });
}
