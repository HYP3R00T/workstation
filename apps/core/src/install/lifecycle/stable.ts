// Making the newest dev version the stable one, on GitHub (.github/workflows/release.yml). Everyone who has
// Workstation gets that one, so it is begun only after the owner's yes on a card (agent/builtins/admin/release.ts).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { needSystemProgram } from "../../base/shared/system-programs.ts";
import {
  calledFor,
  compareVersions,
  type Level,
  newestOf,
  readVersion,
  type StableChoice,
  stableChoices,
  versionText,
} from "../../base/shared/version.ts";
import { listReleases, REPOSITORY } from "./releases.ts";

const run = promisify(execFile);
const gh = async (...args: string[]): Promise<string> =>
  (
    await run(needSystemProgram("gh"), [...args, "--repo", REPOSITORY], {
      timeout: 60_000,
    })
  ).stdout.trim();

export type Candidate = {
  /** The newest dev version. */
  version: string;
  /** What it can be called as the stable version. */
  choices: StableChoice[];
  notes: string;
};

/** What could become the stable version. Throws when nothing came after the last one. */
export async function stableCandidate(): Promise<Candidate> {
  const all = await listReleases("dev");
  const newest = all.find((one) => one.dev);
  const last = newestOf(all.map(({ version }) => version)).stable;
  const to = readVersion(newest?.version ?? "");
  if (newest === undefined || to === undefined)
    throw new Error("There is no dev version yet.");
  const since = all.filter((one) => {
    const version = readVersion(one.version);
    return version !== undefined && compareVersions(version, last) > 0;
  });
  const choices = stableChoices(
    last,
    to,
    calledFor(since.map(({ notes }) => notes).join("\n"), last),
  );
  if (choices.length === 0)
    throw new Error(`${versionText(last)} is stable already.`);
  return { version: newest.version, choices, notes: newest.notes };
}

/** Has GitHub build the commit of that dev version again as the stable version, and publish it. */
export async function releaseStable(
  dev: string,
  level: Level,
): Promise<string> {
  const isOn = await gh("variable", "get", "PUBLISH_RELEASES").catch(() => "");
  if (isOn !== "true")
    throw new Error(
      "Publishing is off: the repository's variable PUBLISH_RELEASES is not true. Only the owner turns it on.",
    );
  await gh(
    ...["workflow", "run", "release.yml", "--ref", "main"],
    ...["--raw-field", `level=${level}`, "--raw-field", `dev=${dev}`],
  );
  return "GitHub is making it, for some minutes. See how it went in a later turn with `gh run list --workflow release.yml`, and tell the owner.";
}
