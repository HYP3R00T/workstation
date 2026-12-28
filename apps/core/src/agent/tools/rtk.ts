// Shorter command output through rtk (https://github.com/rtk-ai/rtk), when it is installed and the owner left
// Tools › Shorter command output on: before `bash` runs a command, `rtk rewrite` names the rtk form of it, such as
// `git status` → `rtk git status`, which prints the same facts in fewer tokens. rtk decides what it can rewrite; a
// command it does not know, or anything that fails, runs unchanged. rtk's own approval rules play no part: Workstation
// has no per-command approvals, so both of its rewrite answers (0 and 3) are taken. It is the owner's own program, in a
// folder agents can write to, so it runs inside the fence.
import { execFile } from "node:child_process";
import { fenced } from "../../safety/fence/fence.ts";

/** How long a rewrite may take before the command runs unchanged. */
const REWRITE_TIMEOUT_MS = 1500;

export type RtkStatus = {
  /** rtk runs from Core's PATH. */
  found: boolean;
  /** Its version, as `rtk --version` prints it. */
  version?: string;
  /** Why it does not run, when the program is there but fails, such as a mise shim with no version chosen. */
  problem?: string;
};

function run(
  args: readonly string[],
  timeout: number,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      ...fenced("rtk", args),
      { timeout, encoding: "utf8", windowsHide: true },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof (error as { code?: unknown }).code === "number"
              ? ((error as { code: number }).code as number)
              : -1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

/** For agents: rtk marks most of what it leaves out with the command that shows it, but not all. */
const NOTE =
  "Commands in bash may run through rtk, which leaves out what is rarely needed, so run them as usual. Where a result says how to see the rest, such as `rtk recall <hash>`, that works. When one lacks what you need or looks wrong, run it again as `rtk bypass <command>` for all of it.";

/** Checks rtk once, then keeps the answer until `refresh`. */
export class Rtk {
  readonly #on: () => boolean;
  #status: Promise<RtkStatus> | undefined;
  #found = false;

  /** `on` is the owner's switch, read at every use. */
  constructor(on: () => boolean) {
    this.#on = on;
  }

  /** What agents are told of it, while it shortens what they read. */
  note(): string | undefined {
    return this.#found && this.#on() ? NOTE : undefined;
  }

  status(): Promise<RtkStatus> {
    this.#status ??= this.#probe().then((status) => {
      this.#found = status.found;
      return status;
    });
    return this.#status;
  }

  refresh(): Promise<RtkStatus> {
    this.#status = undefined;
    return this.status();
  }

  async #probe(): Promise<RtkStatus> {
    const result = await run(["--version"], 3000);
    if (result.code === 0)
      return { found: true, version: result.stdout.trim() };
    if (
      (result.code === -1 && result.stderr === "") ||
      /^bwrap: execvp rtk: No such file/m.test(result.stderr)
    )
      return { found: false };
    const line = `${result.stderr}\n${result.stdout}`
      .split("\n")
      .map((item) => item.trim())
      .find((item) => item !== "");
    return {
      found: false,
      ...(line === undefined ? {} : { problem: line.slice(0, 300) }),
    };
  }

  /** The rtk form of `command`, or undefined to run it as it is. */
  async rewrite(command: string): Promise<string | undefined> {
    if (!this.#on() || !(await this.status()).found) return undefined;
    const result = await run(["rewrite", "--", command], REWRITE_TIMEOUT_MS);
    if (result.code !== 0 && result.code !== 3) return undefined;
    const rewritten = result.stdout.trim();
    return rewritten === "" || rewritten === command ? undefined : rewritten;
  }
}
