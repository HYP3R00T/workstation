// Making the newest dev version the stable one, on GitHub (.github/workflows/release.yml). Everyone who has
// Workstation gets that one, so it is begun only after the owner's yes on a card (builtins/admin/release.ts).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { needSystemProgram } from "../fence/system-programs.ts";
import {
  type Level,
  readVersion,
  type StableChoice,
  stableChoices,
} from "../shared/version.ts";
import { listReleases, REPOSITORY } from "./releases.ts";

/** Came before there were releases, so GitHub lists none of it. */
const FIRST = "0.1.0";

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
  const last = all.find((one) => !one.dev)?.version ?? FIRST;
  const [from, to] = [readVersion(last), readVersion(newest?.version ?? "")];
  if (newest === undefined || from === undefined || to === undefined)
    throw new Error("There is no dev version yet.");
  const choices = stableChoices(from, to);
  if (choices.length === 0) throw new Error(`${last} is stable already.`);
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
