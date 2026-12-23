// Moving the live copy (storage/live.ts) to a finished commit, apart from Core, which it stops:
//
//   1. Fetch the commit into the live copy's own repository, and lay it out as a version of its own.
//   2. Install its packages and build the web app, then try it: a Core of that version on an empty home must answer and
//      serve every file of the page. What runs before stays as it is until all of this worked.
//   3. Stop Core gracefully, make a full backup, point `current` at the new version and start it.
//   4. If it is not healthy: point back, put the backup in place and start the version from before.
//
// What agents wrote runs only inside the fence here, with only the new version open to it, a home folder of its own and
// the system's programs. Packages come from the live copy's own store, and pnpm holds them to the lockfile's checksums.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fenced } from "../fence/fence.ts";
import { originAt, PAGE_PORT } from "../shared/address.ts";
import { dataUserHome, type Home, writePrivateFile } from "../storage/home.ts";
import {
  CODE,
  type Live,
  type LiveAbout,
  liveAt,
  readJson,
  type Version,
  versionIn,
} from "../storage/live.ts";
import { finished } from "../worktrees/finished.ts";
import { makeBackup, prepareRestore } from "./backup.ts";
import { hasService } from "./service.ts";
import {
  dataFolderOf,
  fenceFor,
  git,
  healthy,
  launch,
  type Outcome,
  type Running,
  runningCore,
  stopCore,
  tail,
} from "./swap.ts";

const KEEP = 3;
const LONG = 30 * 60 * 1000;

/** The environment of a build: none of the owner's settings or programs, which agents can change. */
const buildEnv = (live: Live): Record<string, string> => ({
  PATH: [
    dirname(live.node),
    dirname(live.pnpm),
    ...["/usr/local/bin", "/usr/bin", "/bin"],
  ].join(delimiter),
  HOME: join(live.build, "home"),
  TMPDIR: join(live.build, "tmp"),
  LANG: "C.UTF-8",
  CI: "true",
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
  live: Live,
  [program, ...args]: [string, ...string[]],
  open: readonly string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): string =>
  execFileSync(...fenced(program, args, { open }), {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: LONG,
    cwd: options.cwd ?? live.root,
    env: { ...buildEnv(live), ...options.env },
  }).trim();

const inRepository = (live: Live, args: string[]) =>
  inBuild(
    live,
    ["git", "--git-dir", live.repository, ...args],
    [live.repository],
  );

/** The live copy of a machine folder, made from the folder of code that is running when there is none. */
async function prepareLive(
  home: Home,
  source: string,
): Promise<[Live, LiveAbout]> {
  const live = liveAt(home.live);
  const about = readJson<LiveAbout>(live.about);
  if (about !== undefined) return [live, about];
  const branch = git(source, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch === "HEAD")
    throw new Error(`Check out a branch in ${source} first.`);
  // Whatever is there was not put there by Workstation.
  if (existsSync(live.root))
    renameSync(live.root, `${live.root}-before-${Date.now()}`);
  for (const path of [
    ...[dirname(live.node), dirname(live.pnpm), live.versions, live.store],
    ...[live.repository, live.build],
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  copyFileSync(process.execPath, live.node, constants.COPYFILE_FICLONE);
  cpSync(dirname(pnpmFile()), dirname(live.pnpm), {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  for (const path of [live.node, live.pnpm]) chmodSync(path, 0o700);
  inRepository(live, ["init", "--quiet", "--bare"]);
  await writePrivateFile(live.launcher, LAUNCHER);
  chmodSync(live.launcher, 0o700);
  const made = { source: resolve(source), branch };
  await writeAbout(live, made);
  return [live, made];
}

const writeAbout = (live: Live, about: LiveAbout) =>
  writePrivateFile(live.about, `${JSON.stringify(about, null, 2)}\n`);

/** pnpm as one program, wherever the PATH's leads. */
function pnpmFile(): string {
  const found = execFileSync(
    "pnpm",
    ["exec", "node", "-p", "process.env.npm_execpath"],
    {
      cwd: CODE,
      encoding: "utf8",
    },
  ).trim();
  if (!lstatSync(found).isFile() || /\.[cm]?js$/.test(found))
    throw new Error("Install pnpm as one program first, as mise does.");
  return found;
}

const LAUNCHER = `#!/bin/sh
# Starts, stops and updates your Workstation. Agents cannot change this folder.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
home=\${here%-live}
[ "$home" = "$HOME/.workstation" ] || export WORKSTATION_HOME="$home"
exec "$here/node/bin/node" "$here/current/apps/core/src/cli/live.ts" "$@"
`;

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const at = probe.address();
      probe.close(() => done(typeof at === "object" ? (at?.port ?? 0) : 0));
    });
  });

/** What is wrong with the page at `url`, or undefined when every file it names is there. */
async function pageProblem(url: string): Promise<string | undefined> {
  const page = await fetch(url);
  const html = await page.text();
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  if (!page.ok || !files.some((file) => file.endsWith(".js")))
    return `The page did not come (${page.status}).`;
  for (const file of files) {
    const answer = await fetch(new URL(file, url));
    if (!answer.ok || /html/.test(answer.headers.get("content-type") ?? ""))
      return `The page's ${file} did not come (${answer.status}).`;
  }
  return undefined;
}

/** Starts a version on an empty home, inside the fence, and says what is wrong with it. */
async function tryOut(live: Live, folder: string): Promise<string | undefined> {
  const trial = join(live.build, "trial");
  rmSync(trial, { recursive: true, force: true });
  mkdirSync(trial, { mode: 0o700 });
  const port = await freePort();
  const log = openSync(join(live.build, "trial.log"), "w", 0o600);
  const child = spawn(
    ...fenced(
      live.node,
      [join(folder, "apps/core/src/main.ts"), "--port", String(port)],
      { open: [live.build] },
    ),
    {
      cwd: folder,
      stdio: ["ignore", log, log],
      env: {
        ...buildEnv(live),
        WORKSTATION_HOME: trial,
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
    return `${last}\n${tail({ stdout: execFileSync("tail", ["-n", "15", join(live.build, "trial.log")]) })}`;
  } finally {
    child.kill("SIGKILL");
    await delay(200);
    rmSync(trial, { recursive: true, force: true });
  }
}

/** The folder of a version for `commit`, built and tried; throws when it is not good. */
async function build(live: Live, commit: string): Promise<string> {
  const folder = join(live.versions, commit.slice(0, 12));
  if (versionIn(folder)?.commit === commit) return folder;
  rmSync(folder, { recursive: true, force: true });
  rmSync(live.build, { recursive: true, force: true });
  for (const path of [
    folder,
    join(live.build, "home"),
    join(live.build, "tmp"),
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  try {
    inBuild(
      live,
      [
        ...["git", "--git-dir", live.repository, "--work-tree", folder],
        ...["checkout", "--force", commit, "--", "."],
      ] as [string, ...string[]],
      [folder, live.build],
      { env: { GIT_INDEX_FILE: join(live.build, "index") } },
    );
    for (const args of [
      ["install", "--frozen-lockfile", "--prefer-offline"],
      ["--filter", "@workstation/web", "build"],
    ])
      inBuild(
        live,
        [live.pnpm, `--config.store-dir=${live.store}`, ...args],
        [folder, live.build, live.store],
        { cwd: folder },
      );
    const problem = await tryOut(live, folder);
    if (problem !== undefined) throw new Error(problem);
    await writePrivateFile(
      join(folder, "version.json"),
      `${JSON.stringify({
        commit,
        subject: inRepository(live, ["log", "-1", "--format=%s", commit]),
        builtAt: new Date().toISOString(),
      } satisfies Version)}\n`,
    );
    rmSync(live.build, { recursive: true, force: true });
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

/** The version `current` leads to. */
export const currentVersion = (live: Live): string | undefined => {
  try {
    return join(live.versions, basename(readlinkSync(live.current)));
  } catch {
    return undefined;
  }
};

function point(live: Live, folder: string): void {
  const next = `${live.current}.next`;
  rmSync(next, { force: true });
  symlinkSync(join("versions", basename(folder)), next);
  renameSync(next, live.current);
}

/** How the live copy's Core is started. */
function coreOf(
  home: Home,
  env: Record<string, string | undefined>,
): Omit<Running, "pid" | "url"> {
  const live = liveAt(home.live);
  const own = home.root === join(homedir(), ".workstation");
  // What a watcher or a terminal's tools left there is not for it.
  const kept = Object.entries(env).filter(
    ([name, value]) =>
      value !== undefined &&
      !/^(WATCH_|npm_|pnpm_|PNPM_SCRIPT|MISE_TASK|NODE_CHANNEL|NODE_OPTIONS|WORKSTATION_SERVICE$|INIT_CWD$)/.test(
        name,
      ),
  ) as [string, string][];
  return {
    command: [live.node, join(live.current, "apps/core/src/main.ts"), "--page"],
    cwd: live.root,
    env: {
      ...Object.fromEntries(kept),
      ...(own ? {} : { WORKSTATION_HOME: home.root }),
    },
    watched: false,
    service: own && hasService(),
  };
}

/** Starts the live copy's Core and waits until it and its page answer; gives what is wrong, if anything is. */
export async function startLive(
  home: Home,
  env: Record<string, string | undefined> = process.env,
  before?: Running,
): Promise<string | undefined> {
  const child = launch(coreOf(home, env), home);
  const page = originAt(Number(env.WORKSTATION_WEB_PORT ?? PAGE_PORT));
  return (
    (await healthy(
      home,
      before,
      120_000,
      () => child !== undefined && child.exitCode !== null,
    )) ?? (await pageProblem(page).catch((error) => String(error)))
  );
}

/** Whether a Core was started from the live copy. */
export const isLive = (core: Running, home: Home): boolean =>
  core.command.some((part) => part.startsWith(`${home.live}/`)) ||
  core.cwd.startsWith(`${home.live}/`);

/** Removes old versions, never the one that runs or ran before it. */
function prune(live: Live, keep: (string | undefined)[]): void {
  const old = readdirSync(live.versions)
    .map((name) => join(live.versions, name))
    .filter((folder) => !keep.includes(folder))
    .sort((a, b) =>
      (versionIn(b)?.builtAt ?? "").localeCompare(versionIn(a)?.builtAt ?? ""),
    );
  for (const folder of old.slice(Math.max(0, KEEP - keep.length)))
    rmSync(folder, { recursive: true, force: true });
}

/** Moves Core from `from` to `to`, with a backup to go back to. */
async function switchTo(
  home: Home,
  live: Live,
  core: Running,
  from: string,
  to: string,
): Promise<{ problem?: string; said: string }> {
  const data = await dataFolderOf(home, core, dataUserHome(home));
  await stopCore(core);
  let backup: string;
  try {
    backup = await makeBackup({
      home,
      data,
      into: join(home.root, "backups"),
      kind: "update",
      keep: KEEP,
    });
  } catch (error) {
    const again = await startLive(home, core.env, core);
    return {
      problem: `the backup failed: ${tail(error)}`,
      said: again === undefined ? "Nothing changed." : `Core: ${again}`,
    };
  }
  point(live, to);
  const problem = await startLive(home, core.env, core);
  if (problem === undefined) return { said: `Backup: ${backup}.` };
  const bad = runningCore(home);
  if (bad !== undefined) await stopCore(bad);
  point(live, from);
  let written = "";
  try {
    const ready = await prepareRestore(backup, home, data);
    const { before } = await ready.swap();
    written = ` What it had written is in ${before}.`;
  } catch (error) {
    written = ` The backup ${backup} could not be put back: ${tail(error)}`;
  }
  const again = await startLive(home, core.env, bad ?? core);
  return {
    problem,
    said: `${again === undefined ? "The version from before runs again." : `The version from before is not healthy either: ${again}`}${written}`,
  };
}

/**
 * Moves the live copy to `want`, a commit or branch of its source, or `back` to the version before; the newest unless
 * given. Without a running Core it is only made ready. `source` is where the first one comes from.
 */
export async function update(
  home: Home,
  want?: string,
  source = CODE,
): Promise<Outcome> {
  await fenceFor(home);
  const [live, about] = await prepareLive(home, source);
  const from = currentVersion(live);
  const now = from && versionIn(from)?.commit;
  const target =
    want === "back"
      ? about.previous
      : (await finished(about.source, want ?? about.branch, now)).commit;
  if (target === undefined)
    return {
      ok: false,
      step: "start",
      detail: "There is no version from before.",
    };
  try {
    inRepository(live, [
      ...["fetch", "--quiet", "--no-tags", "--prune", about.source],
      ...["+refs/heads/*:refs/heads/*", "+refs/remotes/*:refs/remotes/*"],
    ]);
  } catch (error) {
    return { ok: false, step: "fetch", detail: tail(error) };
  }
  let to: string;
  try {
    to = inRepository(live, [
      ...["rev-parse", "--verify", "--quiet", "--end-of-options"],
      `${target}^{commit}`,
    ]);
  } catch {
    return {
      ok: false,
      step: "start",
      detail: `${about.source} has no finished commit ${target}.`,
    };
  }
  const steps = { ...(now === undefined ? {} : { from: now }), to };
  if (to === now)
    return { ok: true, step: "start", detail: "Already up to date.", ...steps };
  let folder: string;
  try {
    folder = await build(live, to);
  } catch (error) {
    return {
      ok: false,
      step: "build",
      detail: `${to.slice(0, 7)} could not be made ready, so nothing changed:\n${tail(error)}`,
      ...steps,
    };
  }
  const core = runningCore(home);
  const what = `Updated to ${to.slice(0, 7)}`;
  if (from === undefined || core === undefined || !isLive(core, home)) {
    point(live, folder);
    await writeAbout(live, {
      ...about,
      ...(now === undefined ? {} : { previous: now }),
    });
    return {
      ok: true,
      step: "done",
      detail: `${what}. ${core === undefined ? "It runs when you start it" : `Workstation still runs from ${core.cwd}: stop it there, then start this one`}: ${live.launcher} start`,
      ...steps,
    };
  }
  const { problem, said } = await switchTo(home, live, core, from, folder);
  if (problem !== undefined)
    return {
      ok: false,
      step: "health",
      detail: `${to.slice(0, 7)} did not run well (${problem}). ${said}`,
      reverted: true,
      ...steps,
    };
  await writeAbout(live, { ...about, ...(now && { previous: now }) });
  prune(live, [folder, from]);
  return { ok: true, step: "done", detail: `${what}. ${said}`, ...steps };
}
