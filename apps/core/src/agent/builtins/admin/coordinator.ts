// A coordinator's own profile and files, and starting it afresh, as admin_self updates them.

import type { UpdateCoordinator } from "@workstation/protocol";
import { inBackground } from "../../../base/shared/in-background.ts";
import { parseColor } from "./items.ts";
import type { AdminOps } from "./ops.ts";
import type { Where } from "./scope.ts";

type Update = {
  name?: string | undefined;
  instructions?: string | undefined;
  color?: string | undefined;
  file?: string | undefined;
  write?: string | undefined;
  replace?: string | undefined;
  with?: string | undefined;
  clear?: boolean | undefined;
};

export async function updateSelf(
  args: Update,
  w: Where,
  ops: AdminOps,
): Promise<string> {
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
    setTimeout(
      () =>
        inBackground(
          ops.host.coordinators.clearCoordinator(),
          ops.host.env.log,
          "clear the coordinator conversation",
        ),
      0,
    );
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
}
