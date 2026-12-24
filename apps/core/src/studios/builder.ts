// The program that builds a studio's Core part or its screens (builds.ts): one order as JSON in, one answer out. It
// keeps away from what is guarded as Core does, and runs nothing of the studio's.
import { text } from "node:stream/consumers";
import { guard } from "../fence/guard.ts";
import { messageOf } from "../shared/errors.ts";
import { buildCore, buildPage, buildWeb } from "./build.ts";
import type { BuildAnswer, BuildOrder } from "./builds.ts";
import { studioStyles, webFolder } from "./styles.ts";

const isPage = (web: string): boolean => /\.html?$/i.test(web);

async function answer({ build, guarded }: BuildOrder): Promise<BuildAnswer> {
  guard(guarded);
  const { folder, input, whole } = build;
  if (build.what === "core")
    return {
      built: { file: await buildCore(folder, input, build.into, whole) },
    };
  if (isPage(input))
    return {
      built: { css: "", ...(await buildPage(build.id, folder, input, whole)) },
    };
  return {
    built: {
      code: await buildWeb(build.id, folder, input, whole),
      css: await studioStyles(webFolder(folder, input)),
      notes: [],
    },
  };
}

const said = await answer(
  JSON.parse(await text(process.stdin)) as BuildOrder,
).catch((error: unknown): BuildAnswer => ({ error: messageOf(error) }));
process.stdout.write(JSON.stringify(said), () => process.exit(0));
