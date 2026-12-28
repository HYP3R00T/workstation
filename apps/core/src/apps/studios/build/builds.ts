// Building a studio from Core: in a program of its own (builder.ts) that ends when it is done. The bundler and the
// style generator take more memory than all else in Core, and a studio is built once and then runs for days.
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { askProgram } from "../../../base/shared/ask-program.ts";
import type { Guarded } from "../../../base/storage/home.ts";
import { guardedPaths } from "../../../safety/fence/guard.ts";
import { buildsOf } from "../exchange/asks.ts";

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
export type Built<B extends Build> = B extends { what: "core" }
  ? { file: string }
  : BuiltWeb;

/** What the builder is told. */
export type BuildOrder = { build: Build; guarded: Guarded };

/** Builds a part of a studio; throws with what is wrong with its code. */
export const built = <B extends Build>(build: B): Promise<Built<B>> =>
  askProgram(new URL("./builder.ts", import.meta.url), {
    build,
    guarded: guardedPaths(),
  } satisfies BuildOrder);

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
