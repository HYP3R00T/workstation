// Making a version of the installed app from its source, and trying it: a Core of it on an empty home must answer and serve
// every file of the page. What runs stays as it is. Moving to the version is update.ts.
//
// What agents wrote runs only inside the fence here, with only the build open to it, a home folder of its own and the
// system's programs. Packages come from the app's own store, and pnpm holds them to the lockfile's checksums.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  closeSync,
  constants,
  cpSync,
  lstatSync,
  mkdirSync,
  openSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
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
} from "../storage/app.ts";
import { flush, flushAll } from "../storage/flush.ts";
import { type Home, writePrivateFile } from "../storage/home.ts";
import { finished } from "../worktrees/finished.ts";
import { pageProblem } from "./app.ts";
import { buildEnv, inBuild, inRepository, layOut } from "./build.ts";
import type { Report } from "./desktop.ts";
import { git, tail } from "./swap.ts";

const MAIN = "main";

/** On the disk before a link leads to it. */
export async function flushVersion(app: App, folder: string): Promise<void> {
  await flushAll(folder);
  await flush(app.versions);
}

/** The app of a machine folder, laid out when there is none, for building from `source`. */
export async function prepareApp(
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
export async function tryOut(
  app: App,
  folder: string,
): Promise<string | undefined> {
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
export async function makeVersion(
  app: App,
  commit: string,
  report: Report,
  /** What it is called (source-version.ts); without one, what its source says. */
  version?: string,
): Promise<string> {
  const folder = join(app.versions, commit.slice(0, 12));
  if (packageIn(folder)?.commit === commit) return folder;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    const source = layOut(app, commit);
    const subject = inRepository(app, ["log", "-1", "--format=%s", commit]);
    for (const [program, ...args] of [
      [app.pnpm, "--filter", "@workstation/web", "build"],
      [
        ...[process.execPath, "apps/core/src/cli/pack.ts", "--to", folder],
        ...[`--commit=${commit}`, `--subject=${subject}`],
      ],
    ] as [string, ...string[]][])
      inBuild(app, [program, ...args], [folder, app.build, app.store], {
        cwd: source,
        // Not as arguments: a version from before this knows none.
        ...(version !== undefined && {
          env: { WORKSTATION_VERSION: version, VITE_VERSION: version },
        }),
      });
    report("try");
    const problem = await tryOut(app, folder);
    if (problem !== undefined) throw new Error(problem);
    rmSync(app.build, { recursive: true, force: true });
    await flushVersion(app, folder);
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}
