// Building a studio from Core: in a program of its own (builder.ts) that ends when it is done. The bundler and the
// style generator take more memory than all else in Core, and a studio is built once and then runs for days.
import { execFile } from "node:child_process";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Guarded, guardedPaths } from "../fence/guard.ts";
import { buildsOf } from "./asks.ts";

const BUILDER = fileURLToPath(new URL("./builder.ts", import.meta.url));
const LONGEST_MS = 120_000;

type Part = {
  folder: string;
  input: string;
  /** Fails for a package that is not there, which else is only missed when the code runs. */
  whole?: true;
};

export type Build =
  | (Part & { what: "core"; into: string })
  | (Part & { what: "web"; id: string });

export type BuiltWeb = { code: string; css: string; notes: string[] };
type Built<B extends Build> = B extends { what: "core" }
  ? { file: string }
  : BuiltWeb;

/** What the builder is told, and what it says. */
export type BuildOrder = { build: Build; guarded: Guarded };
export type BuildAnswer =
  | { built: { file: string } | BuiltWeb }
  | { error: string };

/** Builds a part of a studio; throws with what is wrong with its code. */
export async function built<B extends Build>(build: B): Promise<Built<B>> {
  const answer = await new Promise<BuildAnswer>((done, fail) => {
    const child = execFile(
      process.execPath,
      [BUILDER],
      { maxBuffer: 256 * 1024 * 1024, timeout: LONGEST_MS },
      (error, stdout, stderr) => {
        try {
          done(JSON.parse(stdout) as BuildAnswer);
        } catch {
          fail(
            new Error(stderr.trim() || error?.message || "The build ended."),
          );
        }
      },
    );
    // It may have ended before it read this; what became of it is told above.
    child.stdin?.on("error", () => {});
    child.stdin?.end(
      JSON.stringify({ build, guarded: guardedPaths() } satisfies BuildOrder),
    );
  });
  if ("error" in answer) throw new Error(answer.error);
  return answer.built as Built<B>;
}

/** Old builds of the studios' Core parts, from earlier runs of Core. Removed at start, never while Core runs. */
export async function clearBuilds(sandboxes: string): Promise<void> {
  try {
    for (const item of await readdir(sandboxes, { withFileTypes: true }))
      if (item.isDirectory())
        await rm(buildsOf(join(sandboxes, item.name)), {
          recursive: true,
          force: true,
        });
  } catch {}
}
