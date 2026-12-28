// A folder that an agent wants in a project: agents may change all of a project's folder for good, so the person says yes
// to it on a card that names it, unless agents may change it for good already.
import { isAbsolute } from "node:path";
import type { AskQuestion } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { ToolExecutionApi } from "../../../models/engine/durable.ts";
import { isStill, mayChange } from "../../../safety/fence/reach.ts";
import { askPerson, WAITING } from "../agree.ts";
import {
  cannotBe,
  isFolder,
  namedPath,
  shortPath,
  startsLine,
} from "../change/folder.ts";
import type { AdminOps } from "./ops.ts";
import { refusal } from "./tool.ts";

const question = (path: string, project: string): AskQuestion => ({
  title: `Add ${shortPath(path)} to the project ${project}?`,
  message: [
    "Agents may then change everything in this folder, for as long as it is in the project.",
    ...startsLine(path),
  ].join("\n\n"),
  kind: "confirm",
  cardOnly: true,
});

/** The folder's real path once it may be added, or what ends or parks the call. */
export async function folderToAdd(
  { folder, project, make }: { folder: string; project: string; make: boolean },
  ops: AdminOps,
  api: ToolExecutionApi,
  context: Context,
): Promise<string | ReturnType<typeof refusal> | typeof WAITING> {
  if (!isAbsolute(folder) && !folder.startsWith("~/"))
    throw new Error("Give the folder's full path, such as ~/Projects/site.");
  const path = namedPath(folder, "/");
  if (make) ops.checkNewFolder(path);
  else if (!isFolder(path)) throw new Error(`There is no folder at ${path}.`);
  const closed = cannotBe(path);
  if (closed !== undefined)
    throw new Error(`${path} cannot be a project's folder: ${closed}.`);
  if (!mayChange(path)) {
    const asked = question(path, project);
    const said = await askPerson(asked, "New project", api, context);
    if (said.kind === "wait") return WAITING;
    if (said.kind === "no") return refusal(said.why);
    if (JSON.stringify(said.question) !== JSON.stringify(asked))
      return refusal(`${path} is not what it was when you asked. Ask again.`);
  }
  if (make) await ops.makeFolder(path);
  if (!isStill(path)) return refusal(`${path} is not a folder of its own.`);
  return path;
}
