// The stable version that dev holds, made there from the newest dev version (raise-version.ts). Everyone who has Workstation
// gets it once it is merged, so that is begun only after the owner's yes on a card (agent/builtins/admin/release.ts).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { needSystemProgram } from "../../base/shared/system-programs.ts";
import { DEVELOPMENT } from "../../base/storage/app.ts";
import { stableAt } from "./raise-version.ts";
import { REPOSITORY } from "./releases.ts";
import { git, inFence } from "./swap.ts";

export type Candidate = {
  version: string;
  /** The commit of dev that the yes is for. */
  commit: string;
  notes: string;
};

/** What can be released as stable. Throws when nothing can. */
export async function stableCandidate(): Promise<Candidate> {
  const commit = git(DEVELOPMENT, ["rev-parse", "refs/heads/dev"]);
  const ready = stableAt(DEVELOPMENT, commit, (program, args, cwd) =>
    inFence(program, args, { cwd }),
  );
  const isOn = await promisify(execFile)(
    needSystemProgram("gh"),
    ["variable", "get", "PUBLISH_RELEASES", "--repo", REPOSITORY],
    { timeout: 60_000 },
  ).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  );
  if (isOn !== "true")
    throw new Error(
      "Publishing is off: the repository's variable PUBLISH_RELEASES is not true. Only the owner turns it on.",
    );
  return { ...ready, commit };
}
