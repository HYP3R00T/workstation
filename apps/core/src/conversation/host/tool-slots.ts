// Gives the tools what they need from the host. Tools are registered before a host exists and know nothing of it, so
// each offers a slot (admin.ops, workers, agentDefs, workerDecisions) that is filled here.
import { resolveAgents, switchedOn } from "../../agents/switches.ts";
import { agentDefs, workers } from "../../agents/use.ts";
import { admin } from "../../builtins/kernel.ts";
import { workerDecisions } from "../../tools/ask.ts";
import { devWorktree, syncDev } from "../../worktrees/checkouts.ts";
import { devAction, mergeAction } from "../../worktrees/dev.ts";
import { takeTurn } from "../../worktrees/folder-lock.ts";
import type { ConversationHost } from "../host.ts";
import type { ConversationOptions } from "../options.ts";
import {
  folderFor,
  profileOf,
  projectOf,
  type StoredConversation,
  workerDraft,
} from "../workspace.ts";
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
    makeFolder: (path) => host.folders.makeWorkspaceFolder(path),
    proposals: () => host.store.state.proposals ?? [],
    dev: (action) => devAction(action, machineHome, options.workstationHome),
    merge: (request) => mergeAction(request, machineHome),
  };
  workers.register = (parentId, childId, task, checkout, cast) =>
    host.coordinators.registerWorker(parentId, childId, task, checkout, cast);
  workers.turn = (childId, signal) => host.workerRuns.turn(childId, signal);
  workers.limitOf = (childId) => host.workerRuns.limitOf(childId);
  agentDefs.effort = (parentId, model, effort) => {
    const parent = host.store.find(parentId);
    return host.models.thinking(
      model ?? parent?.model ?? host.models.defaults(host.store.state).model,
      effort,
    ).level;
  };
  workers.checkoutOf = (id) => host.store.find(id)?.checkout;
  agentDefs.checkout = async (parentId, key) => {
    const parent = host.store.find(parentId);
    if (parent?.coordinatorOf === undefined) return undefined;
    const project = host.store.state.projects.find(
      (item) => item.id === parent.coordinatorOf,
    );
    const folder = project?.folders[0];
    if (project?.isolation !== true || folder === undefined) return undefined;
    const dev = await devWorktree(folder);
    if (dev !== undefined) {
      // One dev worktree per repository: its workers take turns in it, and each turn starts from the main branch's
      // latest commits when nothing is left uncommitted.
      await takeTurn(dev.path, key);
      const synced = await syncDev(dev).catch(() => "");
      host.env.log.info(
        `project ${project.id}: dev worktree ${dev.path}: ${synced}`,
      );
      return dev;
    }
    // Outside git there is no worktree to give: the project's workers take turns in its folder instead.
    host.env.log.info(
      `project ${project.id}: ${folder} is not a git repository with a commit, so its workers take turns`,
    );
    await takeTurn(folder, key);
    return undefined;
  };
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
    profileOf(host.store.state, host.store.find(id))?.agents ??
    // The agent a conversation has become says who it lists, as a profile does.
    host.activeAgent.activeLists.get(id) ??
    "none";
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
    // A child has a copy of its parent's tools, Core's own and a coordinator's alike.
    return { instructions };
  };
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
      ),
    );
  };
}
