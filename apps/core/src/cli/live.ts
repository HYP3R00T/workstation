// What the owner runs the live copy with, as `~/.workstation-live/workstation` (storage/live.ts):
//
//   workstation start | stop | restart | login | status
//   workstation update [commit | branch | back]
//   workstation backup | restore <file>
//   workstation ws ["a message for Athena"]
import { homedir } from "node:os";
import { runningCore, stopCore } from "../lifecycle/swap.ts";
import { currentVersion, isLive, startLive } from "../lifecycle/update.ts";
import { resolveHome } from "../storage/home.ts";
import { liveAt, versionIn } from "../storage/live.ts";

const [command = "status", ...rest] = process.argv.slice(2);
const home = resolveHome();
const live = liveAt(home.live);
const core = runningCore(home);

/** Runs another of these commands in this process. */
const run = async (name: string, args: readonly string[] = rest) => {
  process.argv.splice(2, process.argv.length, ...args);
  await import(`./${name}.ts`);
};
const fail = (why: string) => {
  console.error(why);
  process.exitCode = 1;
};

switch (command) {
  case "start":
    if (core !== undefined && !isLive(core, home)) {
      fail(`Workstation runs from ${core.cwd}. Stop it there first (Ctrl-C).`);
      break;
    }
    if (core === undefined) {
      const problem = await startLive(home);
      if (problem !== undefined) {
        fail(`${problem}\nIts log is ${home.logs}/core-restart.log.`);
        break;
      }
      console.log("Workstation runs, also when you close this terminal.");
    } else console.log("Workstation is running.");
    await run("login-link", []);
    break;
  case "stop":
    if (core === undefined) console.log("Workstation is not running.");
    else if (!isLive(core, home))
      fail(`Workstation runs from ${core.cwd}. Stop it there (Ctrl-C).`);
    else {
      console.log("Stopping, once running answers have ended.");
      await stopCore(core);
    }
    break;
  case "status": {
    const at = currentVersion(live);
    const version = at === undefined ? undefined : versionIn(at);
    console.log(
      `${core === undefined ? "Not running" : isLive(core, home) ? "Running" : `Running from ${core.cwd}`}. Version ${version?.commit.slice(0, 7) ?? "none"}${version === undefined ? "" : `: ${version.subject}`}`,
    );
    console.log(
      `${live.launcher.replace(homedir(), "~")} start | stop | restart | login | update [commit | back] | backup | restore <file> | ws`,
    );
    break;
  }
  case "login":
    await run("login-link");
    break;
  case "restore":
    await run("backup", ["--restore", ...rest]);
    break;
  case "restart":
  case "update":
  case "backup":
  case "ws":
    await run(command);
    break;
  default:
    fail(`No command ${command}.`);
}
