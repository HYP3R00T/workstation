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
// Most of steps 1 and 2 is in make.ts, and the switch itself, steps 4 to 7, in switch.ts.
//
// Going back needs none of that: the versions from before are still there. It works also when Core does not.
import { constants, existsSync, mkdirSync, rmSync } from "node:fs";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { appAt, CODE, packageIn, versionAt } from "../../base/storage/app.ts";
import type { Home } from "../../base/storage/home.ts";
import { finished, noUpdate } from "../../computer/worktrees/finished.ts";
import { writeCommand } from "./app.ts";
import { inRepository } from "./build.ts";
import type { Report } from "./desktop.ts";
import { bringDesktop } from "./desktop-build.ts";
import { allLeft, finishSwitch, leftOf } from "./left.ts";
import { flushVersion, makeVersion, prepareApp, tryOut } from "./make.ts";
import { fenceFor, type Outcome, tail } from "./swap.ts";
import { settle } from "./switch.ts";

const short = (commit: string) => commit.slice(0, 7);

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
