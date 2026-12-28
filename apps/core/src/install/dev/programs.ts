// Workstation Dev as the installed Core sees it: whether it runs, and starting and stopping it for Athena (admin_dev). It
// does what the tasks in mise.toml do. Agents can change those tasks and pitchfork.toml, so both are read inside the
// fence only.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DEV_NAME, HOST } from "../../base/shared/address.ts";
import { APP } from "../../base/storage/app.ts";
import { fenced, fenceState } from "../../safety/fence/fence.ts";
import { tail } from "../lifecycle/swap.ts";
import { runInDev } from "./places.ts";

/** Its page's port, as in pitchfork.toml. */
const PORT = 5174;
export const DEV_PAGE = `http://${DEV_NAME}:${PORT}`;

/** The project's own Node, pnpm and pitchfork. */
const tools = (...command: string[]) => ["exec", "--", ...command];

/** Whether its page answers. */
export const devRuns = (): Promise<boolean> =>
  fetch(`http://${HOST}:${PORT}/favicon.svg`, {
    signal: AbortSignal.timeout(2000),
  }).then(
    ({ ok }) => ok,
    () => false,
  );

function mayRun(): void {
  if (APP === undefined)
    throw new Error(
      "Only the installed Workstation starts and stops Workstation Dev.",
    );
  if (!fenceState().on)
    throw new Error("Workstation Dev runs only inside the fence.");
}

/** Starts Core and the page of Dev from the code in `tree`, whichever does not run yet. */
export async function startDev(tree: string): Promise<string> {
  mayRun();
  try {
    await promisify(execFile)(
      ...fenced(
        "mise",
        tools("pnpm", "install", "--frozen-lockfile", "--prefer-offline"),
        { write: [tree] },
      ),
      { cwd: tree, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60_000 },
    );
  } catch (error) {
    throw new Error(`Its packages could not be installed: ${tail(error)}`);
  }
  const ran = await runInDev("mise", tools("pitchfork", "start", "web"), {
    cwd: tree,
  });
  if (ran.code !== 0)
    throw new Error(`Workstation Dev did not start: ${lastOf(ran.output)}`);
  return `Workstation Dev runs at ${DEV_PAGE}, from the code in ${tree}, and follows each file you save. Its data is its own and made up. Look at it yourself with the browser tool, and give the owner that address to try.`;
}

export async function stopDev(tree: string): Promise<string> {
  mayRun();
  if (!(await devRuns())) return "Workstation Dev is not running.";
  const ran = await runInDev("mise", tools("pitchfork", "supervisor", "stop"), {
    cwd: tree,
  });
  if (ran.code !== 0)
    throw new Error(`Workstation Dev did not stop: ${lastOf(ran.output)}`);
  return "Workstation Dev has stopped.";
}

const lastOf = (output: string) => output.trim().slice(-1500);
