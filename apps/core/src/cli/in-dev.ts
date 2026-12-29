// Runs a command where Workstation Dev runs, inside its fence, as the tasks in mise.toml do:
//
//   node apps/core/src/cli/in-dev.ts pitchfork logs core
import { openDev, runInDev } from "../install/dev/places.ts";

const [program, ...args] = process.argv.slice(2);
if (program === undefined) throw new Error("Name the command to run.");
await openDev();
const { code } = await runInDev(program, args, {
  cwd: process.cwd(),
  shown: true,
});
process.exitCode = code;
