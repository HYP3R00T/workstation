// The stable version that dev holds, made there from the newest dev version (raise-version.ts). Everyone who has Workstation
// gets it once it is merged, so that is begun only after the owner's yes on a card (agent/builtins/admin/release.ts).
import { DEVELOPMENT } from "../../base/storage/app.ts";
import { stableAt } from "./raise-version.ts";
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
  return { ...ready, commit };
}
