// Workstation's next version, made by Changesets from the notes in .changeset (https://changesets.dev). A merge into the
// main branch releases what its files say (.github/workflows/release.yml), so this comes right before it. See
// docs/develop/releases.md.
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  compareVersions,
  readVersion,
  type Version,
} from "../../base/shared/version.ts";

export type Run = (program: string, args: string[], cwd: string) => string;

/** All that a version changes, for git: only that, and all but that. */
const ONLY = [":(glob)**/package.json", "CHANGELOG.md", ".changeset"];
const BUT = [
  ":(exclude,glob)**/package.json",
  ":(exclude)CHANGELOG.md",
  ":(exclude).changeset",
];
/** The notes that a dev version has already, kept for the stable one. */
const USED = ".changeset/pre";
const RAISE = "node apps/core/src/cli/raise-version.ts";

const isStable = (version: string) => readVersion(version)?.dev === undefined;

/** The versions that are out, oldest first, by the tags that are here. */
const released = (folder: string, run: Run): string[] =>
  run("git", ["tag", "--list", "v*"], folder)
    .split("\n")
    .map((tag) => tag.slice(1))
    .filter((text) => readVersion(text) !== undefined)
    .sort((a, b) =>
      compareVersions(readVersion(a) as Version, readVersion(b) as Version),
    );

/** The version that the files of a commit say. */
const versionAt = (folder: string, commit: string, run: Run): string =>
  (
    JSON.parse(run("git", ["show", `${commit}:package.json`], folder)) as {
      version: string;
    }
  ).version;

/** Outside dev mode the next notes would make a stable version. Only making one leaves it, and comes back at once. */
function mustBeInDevMode(folder: string): void {
  const file = join(folder, ".changeset/pre.json");
  const pre = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  if (pre.mode !== "pre" || pre.tag !== "dev")
    throw new Error(
      '.changeset/pre.json does not say mode "pre" and tag "dev". Take back the change to it.',
    );
}

/** The notes that no version has yet, or with `all` those that only dev versions have too. */
function notesIn(folder: string, all = false): string[] {
  const notes = globSync(all ? ".changeset/**/*.md" : ".changeset/*.md", {
    cwd: folder,
  });
  // Changesets would make 1.0.0 of it.
  const major = notes.find((note) =>
    /^["']?workstation["']?: *major/m.test(
      readFileSync(join(folder, note), "utf8"),
    ),
  );
  if (major !== undefined)
    throw new Error(
      `${major} says major, which makes 1.0.0. Before that, a change that breaks something is minor.`,
    );
  return notes;
}

/** A stable version is the newest dev version with another number and its own changelog: nobody has tried anything else. */
function mustBeTried(folder: string, commit: string, run: Run): void {
  const tried = released(folder, run).findLast((one) => !isStable(one));
  if (tried === undefined) throw new Error("There is no dev version yet.");
  const more = run(
    "git",
    ["diff", "--name-only", `v${tried}`, commit, "--", ".", ...BUT],
    folder,
  );
  if (more !== "")
    throw new Error(
      `A stable version holds only what the newest dev version, ${tried}, has. These files differ, so make a dev version of them first:\n${more}`,
    );
}

/**
 * Raises all packages to what the notes call for. As a dev version that is one commit, and without new notes nothing
 * changes. A stable version is left uncommitted: its part of the changelog is written anew before that. Returns the version.
 */
export function raiseVersion(
  folder: string,
  to: "dev" | "stable",
  run: Run,
): string {
  const before = versionAt(folder, "HEAD", run);
  if (isStable(before) && !released(folder, run).includes(before))
    throw new Error(
      `The stable version ${before} is made and not out yet. Release it first.`,
    );
  if (run("git", ["status", "--porcelain", "--", ...ONLY], folder) !== "")
    throw new Error(
      "Commit the changes to the notes, the changelog and the package.json files first. When they are left from a stable version that stopped halfway, take them back instead (docs/develop/releases.md).",
    );
  mustBeInDevMode(folder);
  const changeset = (...args: string[]) =>
    run("pnpm", ["exec", "changeset", ...args], folder);
  if (to === "stable") {
    mustBeTried(folder, "HEAD", run);
    if (notesIn(folder, true).length === 0)
      throw new Error(`There are no notes since ${before}.`);
    changeset("pre", "exit");
    changeset("version");
    changeset("pre", "enter", "dev");
  } else {
    if (notesIn(folder).length === 0) return before;
    changeset("version");
  }
  const { version } = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8"),
  ) as { version: string };
  // Each of these holds packages of its own, with the root's version.
  for (const file of run("git", ["ls-files", "*pnpm-workspace.yaml"], folder)
    .split("\n")
    .filter(Boolean))
    run(
      "pnpm",
      ["version", version, "-r", "--no-git-checks", "--allow-same-version"],
      join(folder, dirname(file)),
    );
  if (to === "dev") {
    run("git", ["add", "--all", "--", ...ONLY], folder);
    run(
      "git",
      ["commit", "--quiet", "-m", `chore: version ${version}`, "--", ...ONLY],
      folder,
    );
  }
  return version;
}

/** Throws when a merge of what is in `folder` would lose notes, or release what it should not. Returns its version. */
export function checkVersion(folder: string, run: Run): string {
  const version = versionAt(folder, "HEAD", run);
  mustBeInDevMode(folder);
  notesIn(folder, true);
  if (notesIn(folder).length > 0)
    throw new Error(`There are notes that no version has yet. Run: ${RAISE}`);
  const out = released(folder, run);
  const newest = out.at(-1);
  if (out.includes(version)) {
    if (
      run(
        "git",
        ["diff", "--name-only", `v${version}`, "HEAD", "--", USED],
        folder,
      ) !== ""
    )
      throw new Error(
        `${version} is out already, and has other notes. Merge main, take its CHANGELOG.md and versions, move the notes that main lacks from ${USED} to .changeset, and run: ${RAISE}`,
      );
  } else if (
    newest !== undefined &&
    compareVersions(
      readVersion(version) as Version,
      readVersion(newest) as Version,
    ) < 0
  )
    throw new Error(
      `${newest} is out already, which is later than ${version}. Merge main first.`,
    );
  else if (isStable(version)) mustBeTried(folder, "HEAD", run);
  return version;
}

/**
 * What the changelog of a commit says of its version. With the parts of versions before it that never came out, as when
 * two merges came close together: nobody would read those otherwise.
 */
export function notesAt(folder: string, commit: string, run: Run): string {
  const version = versionAt(folder, commit, run);
  const parts = run("git", ["show", `${commit}:CHANGELOG.md`], folder)
    .split(/^## /m)
    .slice(1);
  const nameOf = (part: string) => part.split(/\s/, 1)[0] ?? "";
  const [own = "", ...older] = parts;
  const text = own.slice(nameOf(own).length).trim();
  if (nameOf(own) !== version || text === "")
    throw new Error(`CHANGELOG.md does not begin with what ${version} brings.`);
  const out = released(folder, run);
  const left = older.slice(
    0,
    Math.max(
      older.findIndex((part) => out.includes(nameOf(part))),
      0,
    ),
  );
  return [text, ...left.map((part) => `## ${part.trim()}`)].join("\n\n");
}

/** The stable version that a commit holds and that is not out, with its notes. Throws when there is none to release. */
export function stableAt(
  folder: string,
  commit: string,
  run: Run,
): { version: string; notes: string } {
  const version = versionAt(folder, commit, run);
  if (!isStable(version) || released(folder, run).includes(version))
    throw new Error(
      `No stable version is ready on dev, which has ${version}. Make it there first: run \`git fetch --tags\` and \`${RAISE} stable\`, write its part of CHANGELOG.md anew as docs/develop/releases.md says, and commit all of it as \`chore: version <version>\`.`,
    );
  mustBeTried(folder, commit, run);
  return { version, notes: notesAt(folder, commit, run) };
}
