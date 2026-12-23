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
const say = (ok: boolean, detail: string) => {
  console.log(process.stdout.isTTY ? detail : JSON.stringify({ ok, detail }));
  process.exitCode = ok ? 0 : 1;
};
if (core === undefined) say(false, "Workstation is not running.");
else {
  await restart(core, home);
  const problem = await healthy(home, core);
  say(problem === undefined, problem ?? "Restarted.");
}
