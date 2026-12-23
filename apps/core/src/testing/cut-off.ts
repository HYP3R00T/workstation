// Cuts a program off in the middle of its work on the disk, as a power cut would, or lets the disk be full from then on.
// `node --import <this file> program` with:
//
//   CUT_FROM   counting begins with the first change to a path that has this in it; the program may set it on its way
//   CUT_AT     which change after that is not made any more
//   CUT_HOW    `kill` ends the program there; `full` makes that write and all later ones fail
//
// `everyCut` runs a program again and again, each time cut off one change later, until it comes through.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const { CUT_AT, CUT_HOW } = process.env;
/** What changes the disk, and of it what needs room there. */
const CHANGES = ["rename", "rm", "symlink", "mkdir", "cp", "writeFile", "open"];
const NEEDS_ROOM = new Set(["symlink", "mkdir", "cp", "writeFile", "open"]);

if (CUT_AT !== undefined) {
  let count = -1;
  const step = (name: string, args: unknown[]): void => {
    if (name === "open" && !/[wa+]/.test(String(args[1] ?? "r"))) return;
    const from = process.env.CUT_FROM ?? "";
    if (count < 0 && !args.some((arg) => String(arg).includes(from))) return;
    count++;
    if (count < Number(CUT_AT)) return;
    if (CUT_HOW !== "full") process.kill(process.pid, "SIGKILL");
    // What is there already takes no more of it.
    else if (
      NEEDS_ROOM.has(name) &&
      !(name === "mkdir" && fs.existsSync(String(args[0])))
    )
      throw Object.assign(new Error("ENOSPC: no space left on device"), {
        code: "ENOSPC",
      });
  };
  // biome-ignore lint/suspicious/noExplicitAny: any function of the module.
  const wrap = (from: any, name: string, key: string) => {
    const real = from[key];
    from[key] = (...args: unknown[]) => {
      step(name, args);
      return real(...args);
    };
  };
  for (const name of CHANGES) {
    wrap(fs, name, `${name}Sync`);
    const real = (fs.promises as unknown as Record<string, unknown>)[name] as (
      ...args: unknown[]
    ) => Promise<unknown>;
    (fs.promises as unknown as Record<string, unknown>)[name] = async (
      ...args: unknown[]
    ) => {
      step(name, args);
      return real(...args);
    };
  }
  syncBuiltinESMExports();
}

export type Cut = { signal: NodeJS.Signals | null; said: string };

/** Not `spawnSync`: what this program started, and the cut one stops, must be seen to end. */
const runCut = (code: string, env: Record<string, string>): Promise<Cut> =>
  new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        ...["--import", fileURLToPath(import.meta.url)],
        ...["--input-type=module-typescript", "--eval", code],
      ],
      {
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let said = "";
    for (const from of [child.stdout, child.stderr])
      from.on("data", (text) => {
        said += text;
      });
    child.once("exit", (_code, signal) => done({ signal, said }));
  });

/** Runs `code`, a module, cut off at the first change, then at the second and so on; `check` looks after each. */
export async function everyCut(
  code: string,
  from: string,
  check: (at: number, run: Cut) => Promise<void>,
  how: "kill" | "full" = "kill",
  before: () => Promise<void> = async () => {},
): Promise<number> {
  for (let at = 0; at < 100; at++) {
    await before();
    const run = await runCut(code, {
      ...{ CUT_FROM: from, CUT_AT: String(at), CUT_HOW: how },
    });
    await check(at, run);
    if (how === "kill" && run.signal === null) return at;
    if (how === "full" && !/ENOSPC|no space/.test(run.said)) return at;
  }
  throw new Error("It never came through.");
}
