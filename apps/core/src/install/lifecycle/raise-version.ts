// Gives every package of Workstation's source its next version, in one commit. A merge into the main branch releases what
// its files say (.github/workflows/release.yml), so this comes right before it. See docs/develop/releases.md.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  compareVersions,
  type Level,
  newestOf,
  nextDev,
  readVersion,
  stableChoices,
  versionText,
} from "../../base/shared/version.ts";

export type Run = (program: string, args: string[], cwd: string) => string;

/** The version that the files in `folder` say, and whether no release has it or a later one. */
export function versionOf(
  folder: string,
  run: Run,
): { version: string; ahead: boolean } {
  const { version } = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8"),
  ) as { version: string };
  const now = readVersion(version);
  const tags = run("git", ["tag", "--list", "v*"], folder).split("\n");
  return {
    version,
    ahead: now !== undefined && compareVersions(now, newestOf(tags).newest) > 0,
  };
}

/**
 * Raises all of them, by the tags that are there, and commits that. Files that are ahead of every release already stay as
 * they are for a dev version: a merge that failed is tried again with the same number. Returns the version.
 */
export function raiseVersion(
  folder: string,
  level: "dev" | Level,
  run: Run,
): string {
  const { version, ahead } = versionOf(folder, run);
  if (level === "dev" && ahead) return version;
  const { newest, stable } = newestOf(
    run("git", ["tag", "--list", "v*"], folder).split("\n"),
  );
  const next =
    level === "dev"
      ? versionText(nextDev(newest))
      : stableChoices(stable, newest).find((one) => one.level === level)
          ?.version;
  if (next === undefined)
    throw new Error(
      `A ${level} version after ${versionText(stable)} would not be newer than ${versionText(newest)}.`,
    );
  const files = run("git", ["ls-files", "*package.json"], folder)
    .split("\n")
    .filter((file) => existsSync(join(folder, file)));
  if (run("git", ["status", "--porcelain", "--", ...files], folder) !== "")
    throw new Error("Commit the changes to the package.json files first.");
  // Each of these holds packages of its own, with the root's version.
  for (const file of run("git", ["ls-files", "*pnpm-workspace.yaml"], folder)
    .split("\n")
    .filter(Boolean))
    run(
      "pnpm",
      ["version", next, "-r", "--no-git-checks", "--allow-same-version"],
      join(folder, dirname(file)),
    );
  run(
    "git",
    ["commit", "--quiet", "-m", `chore: version ${next}`, "--", ...files],
    folder,
  );
  return next;
}
