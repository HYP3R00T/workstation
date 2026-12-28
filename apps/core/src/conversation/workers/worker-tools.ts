// What the tools that hand work out (`agent`, `ask_human`) get from the conversations: starting, following and landing it.
import { workers } from "../../agent/agents/use.ts";
import { workerDecisions } from "../../agent/tools/ask.ts";
import type { ConversationHost } from "../host.ts";

export function connectWorkers(host: ConversationHost): void {
  workers.register = (parentId, childId, task, checkout, cast) =>
    host.coordinators.registerWorker(parentId, childId, task, checkout, cast);
  workers.turn = (childId, signal) => host.workerRuns.turn(childId, signal);
  workers.behind = (id) => host.coordinators.handsOut(id);
  workers.limitOf = (childId) => host.workerRuns.limitOf(childId);
  workers.checkoutOf = (id) => host.store.find(id)?.checkout;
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
}
