// A project's settings, folders, commands and status note, as admin_organize updates them.

import type { UpdateProject } from "@workstation/protocol";
import { parseColor, parseIcon } from "./items.ts";
import type { AdminOps, ProjectReport } from "./ops.ts";
import { folderToAdd } from "./project-folder.ts";
import { projectFor, type Where } from "./scope.ts";
import type { ToolApi, ToolContext, ToolResult } from "./tool.ts";

type Update = {
  project?: string | undefined;
  name?: string | undefined;
  icon?: string | undefined;
  color?: string | undefined;
  instructions?: string | undefined;
  autoCompaction?: boolean | undefined;
  status?: string | undefined;
  report?: ProjectReport | undefined;
  addFolder?: string | undefined;
  removeFolder?: string | undefined;
};

export async function updateProject(
  args: Update,
  w: Where,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  const found = projectFor(w, args.project);
  const patch: UpdateProject = {};
  const done: string[] = [];
  let agreed: string | undefined;
  if (args.name !== undefined) {
    const name = args.name.trim();
    if (name === "") throw new Error("Give it a name.");
    patch.name = name;
    done.push(`renamed to "${name}"`);
  }
  if (args.icon !== undefined) {
    patch.icon = parseIcon(args.icon);
    done.push(`icon set to ${patch.icon}`);
  }
  if (args.color !== undefined) {
    patch.color = parseColor(args.color);
    done.push(`color set to ${patch.color}`);
  }
  if (args.instructions !== undefined) {
    patch.instructions = args.instructions;
    done.push("instructions changed");
  }
  if (args.status !== undefined) {
    patch.status = args.status;
    done.push(
      args.status.trim() === "" ? "status note removed" : "status note updated",
    );
  }
  if (args.autoCompaction !== undefined) {
    patch.autoCompaction = args.autoCompaction;
    done.push(`auto-compaction ${args.autoCompaction ? "on" : "off"}`);
  }
  if (args.addFolder !== undefined || args.removeFolder !== undefined) {
    if (w.scope.kind === "project")
      throw new Error(
        "A project coordinator cannot change the project's folders.",
      );
    if (found.sandbox === true)
      throw new Error(
        "This project works in a sandbox, which its folders decide. Only the person changes them, in the project's settings.",
      );
    const folders = found.folders.filter((item) => item !== args.removeFolder);
    if (args.addFolder !== undefined && !folders.includes(args.addFolder)) {
      const added = await folderToAdd(
        { folder: args.addFolder, project: found.name, make: false },
        ops,
        api,
        context,
      );
      if (typeof added !== "string") return added;
      agreed = added;
      if (!folders.includes(added)) folders.push(added);
    }
    if (folders.length === 0)
      throw new Error("A project keeps at least one folder.");
    patch.folders = folders;
    done.push(`folders now ${folders.join(", ")}`);
  }
  if (args.report !== undefined) {
    if (found.coordinator !== w.caller)
      throw new Error(
        "Only the project's coordinator can send its update to Athena.",
      );
    await ops.reportProject(w.caller, args.report);
    done.push("update delivered to Athena");
  }
  if (done.length === 0) throw new Error("Nothing to change.");
  if (Object.keys(patch).length > 0)
    await ops.host.projects.updateProject(found.id, patch, agreed);
  return `Project "${found.name}": ${done.join("; ")}.`;
}
