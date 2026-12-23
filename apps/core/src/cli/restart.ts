// Restarts the running Core gracefully and checks it comes back healthy: running turns end first (or continue after),
// then a new process must answer and load its conversations. What the Update button, scripts/merge-dev.ts and the
// owner's own scripts use; prints one JSON line and exits 1 when Core is not healthy.
//
//   node apps/core/src/cli/restart.ts [--home <machine folder>]     (workstation restart)
import { parseArgs } from "node:util";
import { healthy, restart, runningCore } from "../lifecycle/swap.ts";
import { resolveHome } from "../storage/home.ts";

const { values } = parseArgs({ options: { home: { type: "string" } } });
const home = resolveHome(values.home);
const core = runningCore(home);
if (core === undefined) {
  console.log(
    JSON.stringify({ ok: false, detail: "No Core is running to restart." }),
  );
  process.exitCode = 1;
} else {
  await restart(core, home);
  const problem = await healthy(home, core);
  console.log(
    JSON.stringify(
      problem === undefined
        ? { ok: true, detail: "Core restarted and is healthy." }
        : { ok: false, detail: problem },
    ),
  );
  process.exitCode = problem === undefined ? 0 : 1;
}
