// admin_update_project: a project's settings, folders, commands and status note.

import type { UpdateProject } from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { COLOR_HINT, ICON_HINT, parseColor, parseIcon } from "./items.ts";
import { folderToAdd } from "./project-folder.ts";
import { projectFor } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminUpdateProject = adminTool({
  name: "admin_update_project",
  deferred: true,
  label: "Update project",
  summary:
    "Change a project's name, icon, color, instructions, status note, auto-compaction, or folders.",
  description:
    "Update a project or its status note. A project coordinator can send Athena a brief update when work is finished or blocked using report. Folder changes are only for the global coordinator.",
  parameters: obj({
    project: opt(
      str({
        description:
          "The project's id or name; a project coordinator may leave it out.",
      }),
    ),
    name: opt(str({ description: "The project's new name." })),
    icon: opt(str({ description: ICON_HINT })),
    color: opt(str({ description: COLOR_HINT })),
    instructions: opt(
      str({
        description: "The project's new instructions; empty removes them.",
      }),
    ),
    autoCompaction: opt(
      bool({
        description:
          "Whether conversations in this project summarize older messages automatically.",
      }),
    ),
    status: opt(
      str({
        description:
          "The project's status note, rewritten whole: what is done, in progress and blocked, in a few short lines. Empty removes it.",
      }),
    ),
    report: opt(
      obj({
        outcome: oneOf(["done", "blocked"]),
        task: str({ description: "Short name of the specific request." }),
        summary: str({
          description:
            "One short sentence with the result or the blocker and what's needed.",
        }),
        handoff: opt(
          str({
            description:
              "Athena handoff ID from the original task, if there is one.",
          }),
        ),
      }),
    ),
    addFolder: opt(
      str({
        description:
          "A folder to add, a full path. The person says yes to it on a card.",
      }),
    ),
    removeFolder: opt(str({ description: "A folder to remove." })),
  }),
  replay: "safe",
  act: async (args, w, ops, api, context) => {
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
        args.status.trim() === ""
          ? "status note removed"
          : "status note updated",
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
      const folders = found.folders.filter(
        (item) => item !== args.removeFolder,
      );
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
  },
});
