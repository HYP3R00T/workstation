// Moving the installed app (storage/app.ts) to another version, apart from Core, which it stops. An update:
//
//   1. Fetches a finished commit of the source into the app's own repository and lays it out in a folder for the build.
//   2. Installs its packages, builds the page and makes the package (pack/pack.ts), then tries that: a Core of it on an
//      empty home must answer and serve every file of the page. What runs stays as it is until all of this worked.
//   3. Stops Core gracefully, makes a full backup, points `current` at the new version and starts it.
//   4. If it is not healthy: points back, puts the backup in place and starts the version from before.
//
// What agents wrote runs only inside the fence here, with only the build open to it, a home folder of its own and the
// system's programs. Packages come from the app's own store, and pnpm holds them to the lockfile's checksums.
//
// Going back needs none of that: the version from before is still there. It works also when Core does not.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  closeSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fenced } from "../fence/fence.ts";
import { originAt } from "../shared/address.ts";
import {
  type App,
  type AppAbout,
  appAt,
  CODE,
  packageIn,
  readJson,
  versionAt,
} from "../storage/app.ts";
import { dataUserHome, type Home, writePrivateFile } from "../storage/home.ts";
import { finished } from "../worktrees/finished.ts";
import { isApp, pageProblem, point, startApp, writeCommand } from "./app.ts";
import { makeBackup, prepareRestore } from "./backup.ts";
import { matchDesktop, type Report } from "./desktop.ts";
import {
  dataFolderOf,
  fenceFor,
  git,
  type Outcome,
  type Running,
  runningCore,
  stopCore,
  tail,
} from "./swap.ts";

const KEEP = 3;
const LONG = 30 * 60 * 1000;
const MAIN = "main";

/** The environment of a build: none of the owner's settings or programs, which agents can change. */
const buildEnv = (app: App): Record<string, string> => ({
  PATH: [
    dirname(process.execPath),
    dirname(app.pnpm),
    ...["/usr/local/bin", "/usr/bin", "/bin"],
  ].join(delimiter),
  HOME: join(app.build, "home"),
  TMPDIR: join(app.build, "tmp"),
  LANG: "C.UTF-8",
  CI: "true",
  pnpm_config_store_dir: app.store,
  ...Object.fromEntries(
    ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "XDG_RUNTIME_DIR"].flatMap(
      (name) => {
        const value = process.env[name];
        return value === undefined ? [] : [[name, value]];
      },
    ),
  ),
});

/** Runs a program of a build, which may change only `open`. */
const inBuild = (
  app: App,
  [program, ...args]: [string, ...string[]],
  open: readonly string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): string =>
  execFileSync(...fenced(program, args, { open }), {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: LONG,
    cwd: options.cwd ?? app.root,
    env: { ...buildEnv(app), ...options.env },
  }).trim();

const inRepository = (app: App, args: string[]) =>
  inBuild(app, ["git", "--git-dir", app.repository, ...args], [app.repository]);

/** The app of a machine folder, laid out when there is none, for building from `source`. */
async function prepareApp(
  home: Home,
  source: string,
): Promise<[App, AppAbout]> {
  const app = appAt(home.app);
  const known = readJson<AppAbout>(app.about);
  if (known !== undefined) return [app, known];
  if (packageIn(source) !== undefined)
    throw new Error("There is nowhere to update from yet.");
  const branch = branchOf(source);
  for (const path of [
    ...[dirname(app.pnpm), app.versions, app.store],
    ...[app.repository, app.build],
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  cpSync(dirname(pnpmFile()), dirname(app.pnpm), {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  chmodSync(app.pnpm, 0o700);
  inRepository(app, ["init", "--quiet", "--bare"]);
  const about = { source: resolve(source), branch };
  await writePrivateFile(app.about, `${JSON.stringify(about, null, 2)}\n`);
  return [app, about];
}

/** Where finished work is: the main branch, or without one the branch that is checked out. */
function branchOf(source: string): string {
  try {
    git(source, ["rev-parse", "--verify", "--quiet", `refs/heads/${MAIN}`]);
    return MAIN;
  } catch {
    return git(source, ["rev-parse", "--abbrev-ref", "HEAD"]);
  }
}

/** pnpm as one program, wherever the PATH's leads. */
function pnpmFile(): string {
  const found = execFileSync(
    "pnpm",
    ["exec", "node", "-p", "process.env.npm_execpath"],
    { cwd: CODE, encoding: "utf8" },
  ).trim();
  if (!lstatSync(found).isFile() || /\.[cm]?js$/.test(found))
    throw new Error("Install pnpm as one program first, as mise does.");
  return found;
}

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const at = probe.address();
      probe.close(() => done(typeof at === "object" ? (at?.port ?? 0) : 0));
    });
  });

/** Starts a version on an empty home, inside the fence, and says what is wrong with it. */
async function tryOut(app: App, folder: string): Promise<string | undefined> {
  const trial = join(app.build, "trial");
  rmSync(trial, { recursive: true, force: true });
  mkdirSync(trial, { mode: 0o700 });
  const port = await freePort();
  // Not where the build could leave a link in its place.
  const said = join(app.root, "trial.log");
  rmSync(said, { force: true });
  const log = openSync(said, "wx", 0o600);
  const child = spawn(
    ...fenced(
      join(folder, "bin/workstation"),
      ["run", "--port", String(port)],
      { open: [app.build] },
    ),
    {
      cwd: folder,
      stdio: ["ignore", log, log],
      env: {
        ...buildEnv(app),
        WORKSTATION_HOME: trial,
        WORKSTATION_WEB_PORT: String(await freePort()),
        WORKSTATION_SCRIPTED: "1",
      },
    },
  );
  try {
    const url = originAt(port);
    let last = "it did not start";
    for (let waited = 0; waited < 60_000; waited += 300) {
      if (child.exitCode !== null) break;
      await delay(300);
      const problem = await pageProblem(url).catch((error) => String(error));
      // Without a sign-in, Core's own routes refuse; that they answer is what counts.
      if (problem === undefined)
        return (await fetch(`${url}/api/workspace`)).status === 401
          ? undefined
          : "Core's routes did not answer.";
      last = problem;
    }
    return `${last}\n${tail({ stdout: execFileSync("tail", ["-n", "15", said]) })}`;
  } finally {
    child.kill("SIGKILL");
    await delay(200);
    rmSync(trial, { recursive: true, force: true });
    closeSync(log);
    rmSync(said, { force: true });
  }
}

/** The folder of a version for `commit`, built and tried; throws when it is not good. */
async function build(
  app: App,
  commit: string,
  report: Report,
): Promise<string> {
  const folder = join(app.versions, commit.slice(0, 12));
  if (packageIn(folder)?.commit === commit) return folder;
  const source = join(app.build, "source");
  rmSync(folder, { recursive: true, force: true });
  rmSync(app.build, { recursive: true, force: true });
  for (const path of [
    ...[folder, source],
    ...[join(app.build, "home"), join(app.build, "tmp")],
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  try {
    inBuild(
      app,
      [
        ...["git", "--git-dir", app.repository, "--work-tree", source],
        ...["checkout", "--force", commit, "--", "."],
      ] as [string, ...string[]],
      [app.build],
      { env: { GIT_INDEX_FILE: join(app.build, "index") } },
    );
    const subject = inRepository(app, ["log", "-1", "--format=%s", commit]);
    for (const [program, ...args] of [
      [app.pnpm, "install", "--frozen-lockfile", "--prefer-offline"],
      [app.pnpm, "--filter", "@workstation/web", "build"],
      [
        ...[process.execPath, "apps/core/src/cli/pack.ts", "--to", folder],
        ...[`--commit=${commit}`, `--subject=${subject}`],
      ],
    ] as [string, ...string[]][])
      inBuild(app, [program, ...args], [folder, app.build, app.store], {
        cwd: source,
      });
    report("try");
    const problem = await tryOut(app, folder);
    if (problem !== undefined) throw new Error(problem);
    rmSync(app.build, { recursive: true, force: true });
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

/** Removes old versions, never the one that runs or the one to go back to. */
function prune(app: App, keep: string[]): void {
  const old = readdirSync(app.versions)
    .map((name) => join(app.versions, name))
    .filter((folder) => !keep.includes(folder))
    .sort((a, b) =>
      (packageIn(b)?.builtAt ?? "").localeCompare(packageIn(a)?.builtAt ?? ""),
    );
  for (const folder of old.slice(Math.max(0, KEEP - keep.length)))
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
};

/** The backup that was made when the app left a version: `commit` is that version's. */
type Left = { commit: string; backup: string };
const leftFile = (app: App) => join(app.root, "left.json");

/** Points the app at another version, with a backup to go back to, and has Core run from it. */
async function move(work: Move): Promise<{ problem?: string; said: string }> {
  const { home, app, core, from, to, back } = work;
  const left = from === undefined ? undefined : packageIn(from)?.commit;
  const env = core?.env ?? process.env;
  const before = versionAt(app, "previous")?.folder;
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
  let backup: string | undefined;
  try {
    // The first time there may be nothing yet.
    if (existsSync(data.root))
      backup = await makeBackup({
        ...{ home, data, into: join(home.root, "backups") },
        ...{ kind: "update", keep: KEEP },
        spare: readJson<Left>(leftFile(app))?.backup,
      });
  } catch (error) {
    if (!back) {
      const again = core && (await startApp(home, env, core));
      return {
        problem: `The backup failed: ${tail(error)}`,
        said: again === undefined ? "Nothing changed." : `Core: ${again}`,
      };
    }
  }
  await point(app, to, from);
  /** Only once the new version runs: until then going back with data means the one before it. */
  const keepLeft = async () => {
    if (!back && backup !== undefined && left !== undefined)
      await writePrivateFile(
        leftFile(app),
        `${JSON.stringify({ commit: left, backup } satisfies Left)}\n`,
      );
  };
  if (core === undefined && !back) {
    await keepLeft();
    return { said: "" };
  }
  const problem =
    (await then?.swap().then(() => undefined, tail)) ??
    (await startApp(home, env, core));
  if (problem === undefined) {
    await keepLeft();
    return { said: backup === undefined ? "" : `Backup: ${backup}.` };
  }
  const bad = runningCore(home);
  if (bad !== undefined) await stopCore(bad);
  if (from === undefined) return { problem, said: "" };
  await point(app, from, before);
  let written = "";
  if (backup !== undefined)
    try {
      const ready = await prepareRestore(backup, home, data);
      written = ` What it had written is in ${(await ready.swap()).before}.`;
    } catch (error) {
      written = ` The backup ${backup} could not be put back: ${tail(error)}`;
    }
  if (core === undefined)
    return { problem, said: `Nothing changed.${written}` };
  const again = await startApp(home, env, bad ?? core);
  return {
    problem,
    said: `${again === undefined ? "The version from before runs again." : `The version from before is not healthy either: ${again}`}${written}`,
  };
}

const short = (commit: string) => commit.slice(0, 7);

type Settling = Partial<Pick<Move, "back" | "data">> & { report?: Report };

/** Moves the app to a version that is there, and says how it went. */
async function settle(
  home: Home,
  app: App,
  to: string,
  { back = false, data, report = () => {} }: Settling = {},
): Promise<Outcome> {
  const from = versionAt(app, "current");
  const next = packageIn(to)?.commit ?? "";
  const steps = { ...(from && { from: from.commit }), to: next };
  const core = runningCore(home);
  const what = `${back ? "Back to" : "Updated to"} ${short(next)}`;
  if (core !== undefined && !isApp(core, home)) {
    await point(app, to, from?.folder);
    return {
      ...{ ok: true, step: "done", ...steps },
      detail: `${what}. Workstation still runs from ${core.cwd}: stop it there, then: workstation start`,
    };
  }
  const { problem, said } = await move({
    ...{ home, app, core, from: from?.folder, to, back, data },
  });
  if (problem !== undefined)
    return {
      ...{ ok: false, step: "health", reverted: true, ...steps },
      detail: `${short(next)} does not run here. ${problem} ${said}${
        back && data === undefined
          ? " If your data is too new for it, take the data from then too: workstation back --data"
          : ""
      }`,
    };
  const desktop = await matchDesktop(home, report);
  prune(app, [to, ...(from ? [from.folder] : [])]);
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
  const to = versionAt(app, "previous");
  if (to === undefined)
    return {
      ok: false,
      step: "start",
      detail: "There is no version from before.",
    };
  const left = readJson<Left>(leftFile(app));
  const data =
    left?.commit === to.commit && existsSync(left.backup)
      ? left.backup
      : undefined;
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
  const folder = join(app.versions, about.commit.slice(0, 12) || about.version);
  if (versionAt(app, "current")?.folder === folder)
    return { ok: true, step: "start", detail: "It is installed." };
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
  await fenceFor(home);
  const [app, about] = await prepareApp(home, source);
  const now = versionAt(app, "current")?.commit;
  const target = await finished(about.source, want ?? about.branch, now);
  if (want === undefined && !target.newer)
    return { ok: true, step: "start", detail: "Already up to date." };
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
  if (to === now)
    return { ok: true, step: "start", detail: "Already up to date." };
  let folder: string;
  try {
    report("build");
    folder = await build(app, to, report);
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
