// Gives the tools what they need from the host. Tools are registered before a host exists and know nothing of it, so
// each offers a slot (admin.ops, workers, agentDefs, workerDecisions) that is filled here.

import { resolveAgents, switchedOn } from "../../agent/agents/switches.ts";
import { agentDefs, workers } from "../../agent/agents/use.ts";
import { admin } from "../../agent/builtins/kernel.ts";
import { workerDecisions } from "../../agent/tools/ask.ts";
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
import {
  folderFor,
  profileOf,
  projectOf,
  type StoredConversation,
  workerDraft,
} from "../workspace/workspace.ts";
import { ownerFolder } from "./env.ts";

export function connectTools(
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
  workers.register = (parentId, childId, task, checkout, cast) =>
    host.coordinators.registerWorker(parentId, childId, task, checkout, cast);
  workers.turn = (childId, signal) => host.workerRuns.turn(childId, signal);
  workers.behind = (id) => host.coordinators.handsOut(id);
  workers.limitOf = (childId) => host.workerRuns.limitOf(childId);
  agentDefs.effort = (parentId, model, effort) => {
    const parent = host.store.find(parentId);
    return host.models.thinking(
      model ?? host.models.modelFor(host.store.state, parent ?? {}),
      effort,
    ).level;
  };
  agentDefs.usual = () => host.env.helperModel();
  workers.checkoutOf = (id) => host.store.find(id)?.checkout;
  agentDefs.checkout = (parentId, key) => host.workerPlaces.take(parentId, key);
  workers.beside = (id) => host.subagents.beside(id);
  workers.told = (id) => host.env.tools.waits.messageCame(id);
  workers.ready = (id) => host.workerPlaces.ready(id);
  workers.land = (id) => host.workerPlaces.land(id);
  workers.close = (id) => host.workerPlaces.close(id);
  workers.senderOf = (id) => host.store.senderOf(id);
  workers.asking = (id, asking) => host.coordinators.setAsking(id, asking);
  workerDecisions.hold = (question) => host.questions.holdQuestion(question);
  workers.finished = async (parentId, text, failed) => {
    const said = await host.hooks.run("helper-finish", parentId, {
      text,
      failed,
    });
    return (said?.add ?? []).map((line) => `\n\n${line}`).join("");
  };
  workers.grade = (childId, text, retried) =>
    host.work.grade(childId, text, retried);
  workers.reported = async (report) => {
    if (!report.deliveredToWaiter)
      host.env.tools.waits.messageCame(report.parentId);
    await host.work.settleWork(
      (row) => row.conversationId === report.childId,
      report.outcome === "answered"
        ? "done"
        : report.outcome === "questions"
          ? "blocked"
          : "failed",
      report.text,
    );
    if (report.deliveredToWaiter) return;
    await host.inbox.addInbox({
      key: report.key,
      kind: "worker_report",
      conversationId: report.parentId,
      title:
        host.store.find(report.childId)?.title ??
        `Background agent in ${host.store.titleOf(report.parentId)}`,
      text: report.text,
      outcome: report.outcome,
    });
  };
  agentDefs.listed = (id) =>
    // Claude Code lists them itself, but for one whose agents are Workstation's own.
    host.env.claude?.mode.claude === true && !host.coordinators.handsOut(id)
      ? "none"
      : (profileOf(host.store.state, host.store.find(id))?.agents ??
        // The agent a conversation has become says who it lists, as a profile does.
        host.activeAgent.activeLists.get(id) ??
        "none");
  // The owner's own files may replace Workstation's profiles: read them before the first answer.
  void host.env.agents.scan(undefined).catch(() => undefined);
  agentDefs.worker = (id, role, checkout) => {
    const stored = host.store.find(id);
    if (stored === undefined) return undefined;
    const draft: StoredConversation = {
      ...workerDraft(stored),
      ...(checkout === undefined ? {} : { checkout }),
    };
    const instructions = host.instructions.instructionsOf(
      host.store.state,
      draft,
      role,
    );
    // Its parent's switches, as the profile of a worker leaves them.
    const tools = host.tools.toolsFor(host.store.state, draft);
    return {
      instructions,
      tools,
    };
  };
  agentDefs.skillTexts = (id, names) => host.skills.textsOf(id, names);
  agentDefs.lookup = async (id) => {
    const stored = host.store.find(id);
    if (stored === undefined) return [];
    const scan = await host.env.agents.scan(
      folderFor(host.store.state, stored),
    );
    return switchedOn(
      resolveAgents(
        scan.agents,
        host.switches.levels("agents", host.store.state, stored),
        host.switches.levels("tools", host.store.state, stored),
      ),
    );
  };
}
