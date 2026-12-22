// admin_update_coordinator: a coordinator's own profile and files, and starting it afresh.

import type { UpdateCoordinator } from "@workstation/protocol";
import { bool, obj, opt, str } from "../../engine/schema.ts";
import { COLOR_HINT, parseColor } from "./items.ts";
import { adminTool } from "./tool.ts";

export const adminUpdateCoordinator = adminTool({
  name: "admin_update_coordinator",
  deferred: true,
  label: "Update coordinator",
  summary:
    "Change the coordinator's own name, color and files (persona, operating, topics; a Lead's lead.md), or clear the global coordinator conversation.",
  description:
    "Change yourself. The global coordinator: its name, color, or one of its own files in its folder (persona: who you are and your voice; operating: how you work; topics/<name>.md: details read when needed), or clear its conversation (needs 'full' mode). A project's Lead: its own lead.md (file \"lead\"), how it runs this project. Write a file whole with `write`, or change one passage with `replace` and `with`. Change these files only when the owner asks; every change is kept in history and can be undone.",
  parameters: obj({
    name: opt(str({ description: "New name for the coordinator." })),
    instructions: opt(
      str({
        description:
          "New general instructions (the Instructions section of persona.md). Pass empty string to clear.",
      }),
    ),
    color: opt(str({ description: COLOR_HINT })),
    file: opt(
      str({
        description:
          'The file to change: "persona", "operating" or "topics/<name>.md" (global coordinator), or "lead" (a project\'s Lead).',
      }),
    ),
    write: opt(str({ description: "The file's whole new text." })),
    replace: opt(
      str({
        description:
          "A passage copied exactly from the file, there once, to replace with `with`.",
      }),
    ),
    with: opt(str({ description: "What replaces `replace`." })),
    clear: opt(
      bool({
        description:
          "Set true to clear the coordinator's conversation and start fresh (requires 'full' mode).",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const file = args.file?.trim();
    const edit =
      args.write !== undefined
        ? { write: args.write }
        : args.replace !== undefined
          ? { replace: args.replace, with: args.with ?? "" }
          : undefined;
    if (file !== undefined && file !== "") {
      if (edit === undefined)
        throw new Error("Give `write`, or `replace` with `with`.");
      if (w.scope.kind === "project") {
        if (file !== "lead" && file !== "lead.md")
          throw new Error('A Lead changes only its own file: "lead".');
        const path = await ops.host.coordinatorFiles.editLead(
          w.scope.projectId,
          edit,
        );
        return `Changed ${path}. It applies from your next answer.`;
      }
      const path = await ops.host.coordinatorFiles.editCoordinatorFile(
        file,
        edit,
      );
      return `Changed ${path}. It applies from your next answer.`;
    }
    if (w.scope.kind !== "global")
      throw new Error(
        'Only the global coordinator can update itself; a Lead changes its file "lead".',
      );
    if (args.clear) {
      setTimeout(() => void ops.host.coordinators.clearCoordinator(), 0);
      return "Clearing the coordinator conversation now.";
    }
    const patch: UpdateCoordinator = {};
    const done: string[] = [];
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (name === "") throw new Error("Give it a name.");
      patch.name = name;
      done.push(`renamed to "${name}"`);
    }
    if (args.instructions !== undefined) {
      patch.instructions = args.instructions;
      done.push("instructions updated");
    }
    if (args.color !== undefined) {
      patch.color = parseColor(args.color);
      done.push(`color set to ${patch.color}`);
    }
    if (done.length === 0) throw new Error("Nothing to change.");
    await ops.host.coordinatorFiles.updateCoordinator(patch);
    return `Coordinator updated: ${done.join("; ")}.`;
  },
});
