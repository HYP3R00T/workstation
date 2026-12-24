// Makes the files of a release: its version and notes from the commits, then every part with that version. GitHub runs it
// and publishes them (.github/workflows/release.yml); nothing here does. See docs/designs/releases.md.
//
//   node scripts/release.ts plan             says what the next dev version would be, and its notes
//   node scripts/release.ts make <folder>    makes the next dev version, of the commit that is checked out
//     --level <suggested | patch | minor | major> [--dev <version>]
//                                            makes the newest dev version stable instead. `--dev` is the one that was
//                                            meant: another is refused
//     --from <address>                       for a rehearsal: where the files will be got from, in place of GitHub
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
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
import { REPOSITORY } from "../apps/core/src/lifecycle/releases.ts";
import {
  compareVersions,
  LEVELS,
  readVersion,
  stableChoices,
  type Version,
  versionText,
} from "../apps/core/src/shared/version.ts";
import { UNRELEASED } from "../packages/protocol/src/names.ts";

const ROOT = join(import.meta.dirname, "..");
/** The next dev version: of the version the commits call for, one after the last dev version of that. */
export function nextDev(
  stable: Version,
  commits: readonly Commit[],
  released: readonly Version[],
): Version {
  const { core } = after(stable, commits);
  const same = released.flatMap((one) =>
    one.dev !== undefined && one.core.join() === core.join() ? [one.dev] : [],
  );
  return { core, dev: Math.max(0, ...same) + 1 };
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

function planDev(): Release | string {
  const before = tagged("HEAD");
  const stable =
    newest(before.filter(({ dev }) => dev === undefined)) ??
    (readVersion(FIRST.version) as Version);
  const last = newest([stable, ...before]) as Version;
  const fresh = commitsIn(`${refOf(last)}..HEAD`);
  if (!fresh.some(changesApp))
    return `Nothing in the app changed since ${versionText(last)}.`;
  return {
    version: nextDev(stable, commitsIn(`${refOf(stable)}..HEAD`), tagged()),
    commit: git("rev-parse", "HEAD"),
    notes: notesOf(fresh),
  };
}

/** Throws when it cannot be made: it was asked for by hand. */
function planStable(level: string, want: string): Release {
  const all = tagged();
  const dev = newest(all.filter((one) => one.dev !== undefined));
  const last =
    newest(all.filter((one) => one.dev === undefined)) ??
    (readVersion(FIRST.version) as Version);
  if (dev === undefined) throw new Error("There is no dev version yet.");
  if (want !== "" && want.replace(/^v/, "") !== versionText(dev))
    throw new Error(
      `${want} is not the newest dev version, ${versionText(dev)} is. A stable version holds all that came before it.`,
    );
  const choices = stableChoices(last, dev);
  if (choices.length === 0)
    throw new Error(`${versionText(last)} is stable already.`);
  const choice = choices.find((one) =>
    level === "suggested" ? one.suggested : one.level === level,
  );
  if (choice === undefined)
    throw new Error(
      `A ${level} version would be lower than ${versionText(dev)}, which is out already. Choose ${choices.map((one) => `${one.level} (${one.version})`).join(" or ")}.`,
    );
  const commit = git("rev-parse", `${refOf(dev)}^{commit}`);
  return {
    ...{ version: readVersion(choice.version) as Version, commit },
    notes: notesOf(commitsIn(`${refOf(last)}..${commit}`)),
  };
}

/** Every package has the same version. What is built then says it by itself: Core, the page and the desktop app. */
function stamp(version: string): void {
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

/** Runs a program in the checkout and shows what it says. */
function run(program: string, ...args: string[]): void {
  console.log(`> ${[program, ...args].join(" ")}`);
  execFileSync(program, args, { cwd: ROOT, stdio: "inherit" });
}

const sha256 = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** Makes a release's files in `to`/files, and starts what was made once. */
async function make(
  planned: Release,
  to: string,
  from: string | undefined,
): Promise<void> {
  const version = versionText(planned.version);
  const files = join(to, "files");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(files, { recursive: true });
  if (git("rev-parse", "HEAD") !== planned.commit)
    git("checkout", "--quiet", "--detach", planned.commit);
  run("pnpm", "install", "--frozen-lockfile");
  run("pnpm", "-r", "typecheck");
  const name = (part: string) =>
    `${part}-${version}-${process.platform}-${process.arch}.tar.gz`;
  const at =
    from ?? `https://github.com/${REPOSITORY}/releases/download/v${version}`;
  /** Runs a script that packs a part in a folder of its own, and takes the one file it made. */
  const pack = (part: string, script: string, ...args: string[]): string => {
    const made = join(to, part);
    run(process.execPath, script, "--to", join(made, "workstation"), ...args);
    const file = globSync("**/*.tar.gz", {
      cwd: made,
      exclude: ["workstation/node_modules"],
    });
    if (file.length !== 1) throw new Error(`${part}: ${file.length} files.`);
    renameSync(join(made, file[0] as string), join(files, name(part)));
    return join(files, name(part));
  };
  stamp(version);
  try {
    run("pnpm", "--filter", "@workstation/web", "build");
    // The app first, then Core's package, which names the app's checksum, then the download for a new computer, which
    // names Core's.
    const packApp = "apps/desktop/scripts/pack.ts";
    const desktop = pack("workstation-desktop", packApp);
    const core = pack(
      ...(["workstation", "apps/core/src/cli/pack.ts", "--file"] as const),
      ...["--release", "--commit", planned.commit],
      `--subject=${git("log", "-1", "--format=%s", planned.commit)}`,
      ...["--desktop", desktop],
      ...["--desktop-url", `${at}/${name("workstation-desktop")}`],
    );
    pack(
      ...(["workstation-installer", packApp, "--core", core] as const),
      ...["--core-url", `${at}/${name("workstation")}`],
    );
  } finally {
    stamp(UNRELEASED);
  }
  const holds = git("rev-list", `--max-count=${NAMED}`, planned.commit);
  writeFileSync(
    join(files, "release.json"),
    `${JSON.stringify({
      version,
      commit: planned.commit,
      /** What it holds, so that an app built from one of these knows that this is for it. */
      commits: holds.split("\n").map((hash) => hash.slice(0, 12)),
    })}\n`,
  );
  const sums = readdirSync(files).map(
    (file) => `${sha256(join(files, file))}  ${file}\n`,
  );
  writeFileSync(join(files, "SHA256SUMS"), sums.join(""));
  // Not among the files: they are what the release says of itself on GitHub.
  writeFileSync(join(to, "notes.md"), planned.notes);
  await check(join(to, "workstation", "workstation"));
}

/** Prints it, and hands it to the steps that follow on GitHub. */
function tell(said: Record<string, string>): void {
  for (const [name, value] of Object.entries(said)) {
    console.log(`${name}=${value}`);
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

/** Starts a made package on an empty home; it must answer with its page. */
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
    options: {
      level: { type: "string", default: "" },
      dev: { type: "string", default: "" },
      from: { type: "string" },
    },
  });
  const [what, to] = positionals;
  const { level, dev, from } = values;
  if (!["", "suggested", ...LEVELS].includes(level))
    throw new Error(`Say suggested, ${LEVELS.join(", ")}.`);
  if (what !== "plan" && (what !== "make" || to === undefined))
    throw new Error("Say plan, or make and a folder.");
  const planned = level === "" ? planDev() : planStable(level, dev);
  if (typeof planned === "string") console.log(planned);
  else {
    if (to === undefined) console.log(planned.notes);
    else await make(planned, resolve(to), from);
    tell({ version: versionText(planned.version), commit: planned.commit });
  }
}
