// Moves the installed app to a finished commit (lifecycle/update.ts): Update now in Preferences, About runs it apart from
// Core, and so does an agent's request once the owner said yes. By hand it is `workstation update`, or
// `workstation back`; from the folder of source it installs the app (mise run app:install).
//
//   node apps/core/src/cli/update.ts [commit | branch | back] [--data] [--json] [--home <machine folder>]
//
// Each run appends one JSON line to `<home>/core/updates.jsonl` and prints it. One update runs at a time.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { alive, type Outcome, tail } from "../lifecycle/swap.ts";
import { goBack, update } from "../lifecycle/update.ts";
import { resolveHome } from "../storage/home.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    home: { type: "string" },
    /** Going back with the data from then. */
    data: { type: "boolean", default: false },
    /** One JSON line for each step, and for how it went. */
    json: { type: "boolean", default: false },
  },
});
const home = resolveHome(values.home);
const lockFile = join(home.core, "update.lock");
const startedAt = new Date().toISOString();

mkdirSync(home.core, { recursive: true });
let outcome: Outcome;
if (existsSync(lockFile) && alive(Number(readFileSync(lockFile, "utf8"))))
  outcome = { ok: false, step: "start", detail: "An update is running." };
else {
  writeFileSync(lockFile, String(process.pid), { mode: 0o600 });
  try {
    outcome =
      positionals[0] === "back"
        ? await goBack(home, values.data)
        : await update(home, positionals[0], undefined, (step, done, total) => {
            if (values.json) console.log(JSON.stringify({ step, done, total }));
          });
  } catch (error) {
    outcome = { ok: false, step: "error", detail: tail(error) };
  } finally {
    rmSync(lockFile, { force: true });
  }
}
const line = JSON.stringify({
  startedAt,
  endedAt: new Date().toISOString(),
  ...outcome,
});
appendFileSync(join(home.core, "updates.jsonl"), `${line}\n`, { mode: 0o600 });
console.log(process.stdout.isTTY && !values.json ? outcome.detail : line);
process.exitCode = outcome.ok ? 0 : 1;
