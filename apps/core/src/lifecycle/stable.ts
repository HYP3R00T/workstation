// Making a beta that proved itself the stable version, on GitHub (.github/workflows/release.yml). Everyone who has
// Workstation gets that one, so it is begun only after the owner's yes on a card (builtins/admin/release.ts).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { needSystemProgram } from "../fence/system-programs.ts";
import { compareVersions, readVersion } from "../shared/version.ts";
import { listReleases, REPOSITORY } from "./releases.ts";

const run = promisify(execFile);
const gh = async (...args: string[]): Promise<string> =>
  (
    await run(needSystemProgram("gh"), [...args, "--repo", REPOSITORY], {
      timeout: 60_000,
    })
  ).stdout.trim();

export type Beta = {
  version: string;
  /** What it will be called. */
  stable: string;
  notes: string;
};

/** The beta to release: the one that is named, or the newest. Throws when there is none that is newer than the stable. */
export async function betaToRelease(want?: string): Promise<Beta> {
  const name = want?.trim().replace(/^v/, "");
  const all = await listReleases("beta");
  const beta = all.find(
    (one) => one.beta && (name === undefined || one.version === name),
  );
  if (beta === undefined)
    throw new Error(
      name === undefined
        ? "There is no beta yet."
        : `There is no beta ${name}.`,
    );
  const stable = beta.version.replace(/-.*$/, "");
  const last = all.find((one) => !one.beta)?.version;
  const [next, before] = [readVersion(stable), readVersion(last ?? "")];
  if (next && before && compareVersions(next, before) <= 0)
    throw new Error(`${last} is stable already.`);
  return { version: beta.version, stable, notes: beta.notes };
}

/** Has GitHub build the same commit again as the stable version, and publish it. */
export async function releaseStable(beta: string): Promise<string> {
  const isOn = await gh("variable", "get", "PUBLISH_RELEASES").catch(() => "");
  if (isOn !== "true")
    throw new Error(
      "Publishing is off: the repository's variable PUBLISH_RELEASES is not true. Only the owner turns it on.",
    );
  await gh(
    ...["workflow", "run", "release.yml", "--ref", "main"],
    ...["--raw-field", `beta=${beta}`],
  );
  return "GitHub is making it, for some minutes. See how it went in a later turn with `gh run list --workflow release.yml`, and tell the owner.";
}
