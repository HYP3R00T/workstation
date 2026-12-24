// Moves the installed app to the newest release, or to a finished commit that is named (lifecycle/update.ts): Update now in Preferences, About runs it apart from
// Core, and so does an agent's request once the owner said yes. By hand it is `workstation update`, or
// `workstation back`; from the folder of source it installs the app (workstation.ts install).
//
//   node apps/core/src/cli/update.ts [commit | branch | back | keep | try <commit>] [--release <version>] [--data] [--json] [--home <machine folder>] [--work <ledger row>]
//
// Each run appends one JSON line to `<home>/core/updates.jsonl` and prints it. One update runs at a time. With --work it
// also notes there that it began: Core tells the agent that asked how it ended (conversation/merge-recovery.ts).
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Report } from "../lifecycle/desktop.ts";
import { oneAtATime } from "../lifecycle/lock.ts";
import { updateNewest, updateToRelease } from "../lifecycle/release-update.ts";
import { fenceFor, type Outcome, tail } from "../lifecycle/swap.ts";
import { keepTrial } from "../lifecycle/trial.ts";
import { goBack, tryVersion, update } from "../lifecycle/update.ts";
import { resolveHome } from "../storage/home.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    home: { type: "string" },
    work: { type: "string" },
    /** A published version, in place of a commit. */
    release: { type: "string" },
    /** Going back with the data from then. */
    data: { type: "boolean", default: false },
    /** One JSON line for each step, and for how it went. */
    json: { type: "boolean", default: false },
  },
});
const home = resolveHome(values.home);
const startedAt = new Date().toISOString();

const journal = join(home.core, "updates.jsonl");
const { work } = values;

mkdirSync(home.core, { recursive: true });
if (work !== undefined)
  appendFileSync(
    journal,
    `${JSON.stringify({ event: "started", work, pid: process.pid, startedAt })}\n`,
    { mode: 0o600 },
  );
const outcome = await oneAtATime<Outcome>(
  join(home.core, "update.lock"),
  { ok: false, step: "start", detail: "An update is running." },
  () => {
    const report: Report = (step, done, total) => {
      if (values.json) console.log(JSON.stringify({ step, done, total }));
    };
    const [what, commit] = positionals;
    if (what === "back") return goBack(home, values.data);
    // It looks in the owner's repository, whose settings agents can change.
    if (what === "keep") return fenceFor(home).then(() => keepTrial(home));
    if (what === "try") return tryVersion(home, commit, report);
    if (values.release !== undefined)
      return updateToRelease(home, values.release, report);
    return what === undefined
      ? updateNewest(home, report)
      : update(home, what, undefined, report);
  },
).catch(
  (error): Outcome => ({ ok: false, step: "error", detail: tail(error) }),
);
const line = JSON.stringify({
  startedAt,
  ...(work === undefined ? {} : { work }),
  endedAt: new Date().toISOString(),
  ...outcome,
});
appendFileSync(journal, `${line}\n`, { mode: 0o600 });
console.log(process.stdout.isTTY && !values.json ? outcome.detail : line);
process.exitCode = outcome.ok ? 0 : 1;
