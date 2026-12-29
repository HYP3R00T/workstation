// What Athena's admin tools get from the conversations: what she may change, and the merges, updates and releases she asks for.
import { admin } from "../../agent/builtins/kernel.ts";
import { resolveHome } from "../../base/storage/home.ts";
import { openFile } from "../../computer/machine/open-in.ts";
import {
  devAction,
  devFolder,
  mergeAction,
} from "../../computer/worktrees/dev.ts";
import {
  DEV_PAGE,
  devRuns,
  startDev,
  stopDev,
} from "../../install/dev/programs.ts";
import {
  releaseStable,
  stableCandidate,
} from "../../install/lifecycle/stable.ts";
import {
  lastUpdate,
  nextVersion,
  startUpdate,
} from "../../install/running/updates.ts";
import type { ConversationHost } from "../host.ts";
import type { ConversationOptions } from "../options.ts";
import { projectOf } from "../workspace/workspace.ts";
import { ownerFolder } from "./env.ts";

export function connectAdmin(
  host: ConversationHost,
  options: ConversationOptions,
): void {
  const machineHome = options.machineHome ?? ownerFolder(options);
  admin.ops = {
    host,
    scopeOf: (id) => {
      if (id === host.store.coordinatorId) return { kind: "global" };
      const stored = host.store.find(id);
      if (stored === undefined || stored.workerOf !== undefined)
        return undefined;
      // A project coordinator, or an ordinary conversation in a project that switched the tools on: that project only.
      const projectId =
        stored.coordinatorOf ?? projectOf(host.store.state, stored).project?.id;
      return projectId === undefined
        ? undefined
        : { kind: "project", projectId };
    },
    ...(options.admin === undefined
      ? {}
      : {
          adminMode: options.admin.mode,
          getSettings: options.admin.getSettings,
          setSetting: options.admin.setSetting,
        }),
    reportProject: (id, report) => host.handoffs.reportProject(id, report),
    isHandoff: (id, handoff) => host.handoffs.isHandoff(id, handoff),
    senderOf: (id) => host.store.senderOf(id),
    openFile: async (path) => {
      const set = options.admin?.getSettings() ?? {};
      const app = await openFile(
        path,
        String(set["openIn.editor"] ?? ""),
        String(set["openIn.terminal"] ?? ""),
      );
      return app.name;
    },
    makeFolder: (path) => host.folders.makeWorkspaceFolder(path),
    checkNewFolder: (path) => void host.folders.newFolder(path),
    proposals: () => host.store.state.proposals ?? [],
    dev: async (action) => {
      if (action === "start") return startDev(await devFolder());
      if (action === "stop") return stopDev(await devFolder());
      const said = await devAction(action);
      if (action !== "status") return said;
      const last = await lastUpdate(resolveHome(machineHome));
      return [
        said,
        `Workstation Dev ${(await devRuns()) ? `runs at ${DEV_PAGE}` : "is not running"}.`,
        ...(last === undefined
          ? []
          : [
              `Last update of what the owner runs, ${last.at}: ${last.ok ? "" : "failed. "}${last.detail}`,
            ]),
      ].join("\n");
    },
    next: nextVersion,
    update: (commit, work) =>
      startUpdate(resolveHome(machineHome), commit, work),
    merge: (request) => mergeAction(request, machineHome),
    stable: stableCandidate,
    releaseStable,
  };
}
