// What a release is made of, worked out from the commits: its version, its notes, and what it says to the app. GitHub
// builds and publishes it (.github/workflows/release.yml); nothing here does. See docs/designs/releases.md.
//
//   node scripts/release.ts plan [--stable [<version of the beta>]] [--to <folder>]
//                                      the next release: a beta of HEAD, or a beta made stable. With --to its notes.md
//                                      and release.json are written there
//   node scripts/release.ts stamp <version>    gives every package of this checkout that version
//   node scripts/release.ts check <folder>     starts a made package on an empty home; it must answer with its page
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { pageProblem } from "../apps/core/src/lifecycle/app.ts";
import {
  after,
  type Commit,
  changesApp,
  FIRST,
  LOG,
  notesOf,
  readLog,
} from "../apps/core/src/lifecycle/changes.ts";
import {
  compareVersions,
  readVersion,
  type Version,
  versionText,
} from "../apps/core/src/shared/version.ts";

const ROOT = join(import.meta.dirname, "..");
/** The next beta: of the version the commits call for, one after the last beta of that. */
export function nextBeta(
  stable: Version,
  commits: readonly Commit[],
  released: readonly Version[],
): Version {
  const { core } = after(stable, commits);
  const same = released.flatMap((one) =>
    one.beta !== undefined && one.core.join() === core.join() ? [one.beta] : [],
  );
  return { core, beta: Math.max(0, ...same) + 1 };
}

const git = (...args: string[]): string =>
  execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

/** Without merges, newest first. */
const commitsIn = (range: string): Commit[] =>
  readLog(git("log", ...LOG, range));

const newest = (versions: readonly Version[]): Version | undefined =>
  [...versions].sort(compareVersions).at(-1);

/** The versions that have a tag, all of them or those `commit` holds. */
const tagged = (commit?: string): Version[] =>
  git(
    "tag",
    "--list",
    "v*",
    ...(commit === undefined ? [] : ["--merged", commit]),
  )
    .split("\n")
    .flatMap((tag) => readVersion(tag.slice(1)) ?? []);

/** Where a version's commits end. */
const refOf = (version: Version): string =>
  versionText(version) === FIRST.version && !tagged().some(isFirst)
    ? FIRST.commit
    : `v${versionText(version)}`;
const isFirst = (version: Version) => versionText(version) === FIRST.version;

/** How many commits a release names; one that is not among them is not known to be in it. */
const NAMED = 5000;

type Release = { version: Version; commit: string; notes: string };

function planBeta(): Release | string {
  const before = tagged("HEAD");
  const stable =
    newest(before.filter(({ beta }) => beta === undefined)) ??
    (readVersion(FIRST.version) as Version);
  const last = newest([stable, ...before]) as Version;
  const fresh = commitsIn(`${refOf(last)}..HEAD`);
  if (!fresh.some(changesApp))
    return `Nothing in the app changed since ${versionText(last)}.`;
  return {
    version: nextBeta(stable, commitsIn(`${refOf(stable)}..HEAD`), tagged()),
    commit: git("rev-parse", "HEAD"),
    notes: notesOf(fresh),
  };
}

function planStable(want: string): Release | string {
  const beta =
    want === ""
      ? newest(tagged().filter((one) => one.beta !== undefined))
      : tagged().find((one) => versionText(one) === want.replace(/^v/, ""));
  if (beta?.beta === undefined)
    return want === "" ? "There is no beta yet." : `There is no beta ${want}.`;
  const version = { core: beta.core, beta: undefined };
  const last =
    newest(tagged().filter((one) => one.beta === undefined)) ??
    (readVersion(FIRST.version) as Version);
  if (compareVersions(version, last) <= 0)
    return `${versionText(last)} is stable already.`;
  const commit = git("rev-parse", `${refOf(beta)}^{commit}`);
  return {
    ...{ version, commit },
    notes: notesOf(commitsIn(`${refOf(last)}..${commit}`)),
  };
}

function plan(planned: Release | string, to: string | undefined): void {
  const said =
    typeof planned === "string"
      ? { release: false, why: planned }
      : {
          release: true,
          version: versionText(planned.version),
          commit: planned.commit,
          beta: planned.version.beta !== undefined,
        };
  if (typeof planned !== "string" && to !== undefined) {
    mkdirSync(to, { recursive: true });
    writeFileSync(join(to, "notes.md"), planned.notes);
    const holds = git("rev-list", `--max-count=${NAMED}`, planned.commit);
    writeFileSync(
      join(to, "release.json"),
      `${JSON.stringify({
        version: versionText(planned.version),
        commit: planned.commit,
        /** What it holds, so that an app built from one of these knows that this is newer. */
        commits: holds.split("\n").map((hash) => hash.slice(0, 12)),
      })}\n`,
    );
  }
  for (const [name, value] of Object.entries(said)) {
    console.log(`${name}=${value}`);
    // The steps that follow on GitHub read these.
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

/** Every package has the same version. What is built then says it by itself: Core, the page and the desktop app. */
function stamp(version: string): void {
  if (readVersion(version) === undefined)
    throw new Error(`${version} is no version.`);
  for (const path of [
    "package.json",
    ...globSync("{apps,packages}/*/package.json", { cwd: ROOT }),
  ]) {
    const file = join(ROOT, path);
    const text = readFileSync(file, "utf8");
    const next = text.replace(/^( {2}"version": )"[^"]*"/m, `$1"${version}"`);
    if (!next.includes(`"version": "${version}"`))
      throw new Error(`${path} says no version.`);
    writeFileSync(file, next);
  }
}

async function check(folder: string): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "ws-release-"));
  const port = 17431;
  const core = spawn(
    join(resolve(folder), "bin/workstation"),
    ["run", "--port", String(port)],
    {
      stdio: "inherit",
      env: {
        ...{ PATH: process.env.PATH, HOME: home, LANG: "C.UTF-8" },
        WORKSTATION_HOME: join(home, "machine"),
        WORKSTATION_WEB_PORT: String(port + 1),
        WORKSTATION_SCRIPTED: "1",
      },
    },
  );
  try {
    let problem: string | undefined = "It did not start.";
    for (let waited = 0; waited < 60_000; waited += 300) {
      if (core.exitCode !== null) break;
      await delay(300);
      problem = await pageProblem(`http://127.0.0.1:${port}`).catch(String);
      if (problem === undefined) return console.log("It runs.");
    }
    throw new Error(problem);
  } finally {
    core.kill("SIGKILL");
    await delay(200);
    rmSync(home, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { stable: { type: "boolean" }, to: { type: "string" } },
  });
  const [what, name = ""] = positionals;
  if (what === "plan")
    plan(values.stable ? planStable(name) : planBeta(), values.to);
  else if (what === "stamp") stamp(name);
  else if (what === "check") await check(name);
  else throw new Error("Say plan, stamp or check.");
}
