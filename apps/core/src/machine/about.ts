// Preferences › About: which Workstation this is.
import { execFile } from "node:child_process";
import { join } from "node:path";
import type { AboutInfo } from "@workstation/protocol";
import { durableVersion } from "../engine/durable-info.ts";
import { fenced } from "../fence/fence.ts";
import { APP, CODE, packageIn, readJson } from "../storage/app.ts";

function run(
  program: string,
  args: readonly string[],
  timeout: number,
  maxBuffer = 1024 * 1024,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      ...fenced(program, args),
      { cwd: CODE, timeout, encoding: "utf8", maxBuffer, windowsHide: true },
      (error, stdout) => resolve(error === null ? stdout.trim() : undefined),
    );
  });
}

export async function aboutInfo(): Promise<AboutInfo> {
  const made = packageIn(CODE);
  const [commit, branch] =
    made === undefined
      ? await Promise.all([
          run("git", ["rev-parse", "--short", "HEAD"], 3000),
          run("git", ["rev-parse", "--abbrev-ref", "HEAD"], 3000),
        ])
      : [made.commit.slice(0, 7)];
  return {
    version:
      readJson<{ version: string }>(join(CODE, "package.json"))?.version ??
      "0.0.0",
    ...(commit === undefined ? {} : { commit }),
    ...(branch === undefined || branch === "HEAD" ? {} : { branch }),
    ...(APP === undefined ? {} : { app: APP.root }),
    node: process.versions.node,
    pi: durableVersion,
  };
}
