// The program that builds a studio's Core part or its screens (builds.ts): one order as JSON in, one answer out. It
// keeps away from what is guarded as Core does, and runs nothing of the studio's.
import { text } from "node:stream/consumers";
import type { Answer } from "../../../base/shared/ask-program.ts";
import { messageOf } from "../../../base/shared/errors.ts";
import { guard } from "../../../safety/fence/guard.ts";
import { buildCore, buildPage, buildWeb } from "./build.ts";
import type { Build, BuildOrder, Built } from "./builds.ts";
import { studioStyles, webFolder } from "./styles.ts";

const isPage = (web: string): boolean => /\.html?$/i.test(web);

async function answer({
  build,
  guarded,
}: BuildOrder): Promise<Answer<Built<Build>>> {
  guard(guarded);
  const { folder, input, whole } = build;
  if (build.what === "core")
    return {
      made: { file: await buildCore(folder, input, build.into, whole) },
    };
  if (isPage(input))
    return {
      made: { css: "", ...(await buildPage(build.id, folder, input, whole)) },
    };
  return {
    made: {
      code: await buildWeb(build.id, folder, input, whole),
      css: await studioStyles(webFolder(folder, input)),
      notes: [],
    },
  };
}

const said = await answer(
  JSON.parse(await text(process.stdin)) as BuildOrder,
).catch(
  (error: unknown): Answer<Built<Build>> => ({ error: messageOf(error) }),
);
process.stdout.write(JSON.stringify(said), () => process.exit(0));
