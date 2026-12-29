// The tasks of an agent that works in the background, after Durable's example 22. A background anchor task owns the child
// conversation, so the parent's Stop and idle waits never reach it; Stop on the anchor (the Agents panel, or action stop)
// ends it and its child. Each message is a reporter task owned by the anchor: it sends the message, sleeps until the child
// answers, then posts the answer back to the parent as a follow-up, unless a wait already took it. Request IDs keep a
// restart from sending a message or a report twice. Durable's README, "Abort and Subagents".

import { endTurn } from "../../../computer/worktrees/folder-lock.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";
import {
  type ConversationId,
  defineSignal,
  defineTask,
  SubmissionSettled,
  type TaskId,
  type TaskRecord,
  type TaskRuntime,
} from "../../../models/engine/durable.ts";
import { num, obj } from "../../../models/engine/schema.ts";
import { agentDefs, branchLine, type Cast, workers } from "../../agents/use.ts";
import {
  type AnswerMessage,
  agentInput,
  childLacks,
  createChild,
  fromChild,
  fromParent,
  inItsPlace,
  reportOf,
  withPreface,
} from "./child.ts";
import type { OwnerRequest } from "./owner-request.ts";

export const ANCHOR_TASK = "workstation.agent";

export const MESSAGE_TASK = "workstation.agent-message";

/** Wakes an anchor to end itself and its child. */
export const AgentStop = defineSignal({
  name: "workstation.agent-stop",
  version: 1,
  schema: obj({}),
});

/** Tells a reporter which call will collect its result instead of receiving a follow-up. */
export const AgentWaited = defineSignal({
  name: "workstation.agent-waited",
  version: 1,
  schema: obj({ taskId: num() }),
});

/** What a report with open questions ends with: how the delegator answers. */
const ANSWER_HOW =
  "It is waiting on you. Answer it with the agent tool's message action, or ask the owner with ask_human first when the decision is theirs.";

export type MessageInput = {
  anchor: number;
  child: number;
  text: string;
  mode: "steer" | "followUp";
  ownerRequest?: OwnerRequest;
  /** The owner's question this message delivers the decision of, by its key: one delivery per question. */
  decision?: string;
};

/** A tool can only park on its own tasks. This task joins the reporters without taking ownership of them. */
export const AgentJoin = defineTask<
  { reporters: number[] },
  { phase: "join" },
  null
>({
  name: "workstation.agent-join",
  version: 1,
  initial: () => ({ phase: "join" }),
  phases: {
    join: (task, runtime, context) =>
      runtime.commit(() => {
        if (task.state.wake?.reason === "tasks")
          return {
            status: "terminal",
            outcome: { status: "completed", result: null },
          };
        return {
          status: "waiting",
          checkpoint: { phase: "join" },
          on: task.input.reporters.map((id) => id as TaskId),
          policy: "allSettled",
        };
      }, context),
  },
  abort: (_task, runtime, context) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    ),
});

type MessageState =
  | { phase: "send" }
  // `retried`: Core sent the child back once because its report failed the grade; its second answer is final.
  | { phase: "report"; retried?: boolean };
type MessageRuntime = TaskRuntime<MessageInput, MessageState, string, object>;

/** What the child's submission came to, and the answer it gave. */
async function answerIn(
  runtime: MessageRuntime,
  retried: boolean,
  context: Context,
) {
  const settled = await runtime.readSignal(
    SubmissionSettled,
    retried ? "retried" : "answered",
    context,
  );
  const record = settled?.kind === "value" ? settled.value : undefined;
  let message: AnswerMessage | undefined;
  if (record?.status === "done" && record.type === "input") {
    const answer = record.answer;
    // The answer is in the child, which the task's own entry reads cannot see; a transaction reads any entry.
    await runtime.commit(async (tx) => {
      message = (await tx.entry(answer))?.model?.[0] as
        | AnswerMessage
        | undefined;
      return undefined;
    }, context);
  }
  return { record, message };
}

/** Sends the child back to its work with what its report lacks. False when it is gone. */
async function sendBack(
  runtime: MessageRuntime,
  childId: number,
  why: string,
  context: Context,
): Promise<boolean> {
  const child = await runtime.conversation(childId as ConversationId, context);
  if (child === undefined) return false;
  await workers.turn(childId, runtime.signal);
  await child.submit(
    {
      type: "input",
      ...agentInput(why, fromParent(runtime.conversationId)),
      requestId: `agent-retry:${runtime.taskId}`,
      whenBusy: "followUp",
      notify: { taskId: runtime.taskId, key: "retried" },
    },
    context,
  );
  await runtime.commit(
    () => ({
      status: "sleeping",
      checkpoint: { phase: "report", retried: true },
      signals: [SubmissionSettled.key("retried")],
    }),
    context,
  );
  return true;
}

/**
 * Ends the reporter with the text when the call that waits for it is live, and says whether it was. A failed or stopped
 * waiter leaves the report to the parent.
 */
async function takenBy(
  runtime: MessageRuntime,
  waiter: TaskId,
  text: string,
  context: Context,
): Promise<boolean> {
  let taken = false;
  await runtime.commit(async (tx) => {
    taken = false;
    const call = await tx.task(waiter);
    if (call === undefined || !live(call) || call.abortRequested)
      return undefined;
    taken = true;
    return {
      status: "terminal",
      outcome: { status: "completed", result: text },
    };
  }, context);
  return taken;
}

/** One message to a child, and its answer reported back. The result is the answer's text. */
export const AgentMessage = defineTask<MessageInput, MessageState, string>({
  name: MESSAGE_TASK,
  version: 1,
  initial: () => ({ phase: "send" }),
  phases: {
    send: async (task, runtime, context) => {
      const child = await runtime.conversation(
        task.input.child as ConversationId,
        context,
      );
      if (child === undefined)
        return runtime.commit(
          () => ({
            status: "terminal",
            outcome: { status: "completed", result: "(the agent is gone)" },
          }),
          context,
        );
      // New work answers whatever it asked last time.
      await workers.asking(task.input.child, false);
      await workers.ready(task.input.child);
      await workers.turn(task.input.child, runtime.signal);
      // Sent by the agent of the conversation that owns this task: the one that spawned the child.
      await child.submit(
        {
          type: "input",
          ...agentInput(
            inItsPlace(task.input.text, task.input.child),
            fromParent(runtime.conversationId),
            task.input.ownerRequest,
          ),
          requestId: `agent-message:${runtime.taskId}`,
          whenBusy: task.input.mode,
          notify: { taskId: runtime.taskId, key: "answered" },
        },
        context,
      );
      await runtime.commit(
        () => ({
          status: "sleeping",
          checkpoint: { phase: "report" },
          signals: [SubmissionSettled.key("answered")],
        }),
        context,
      );
    },
    report: async (task, runtime, context) => {
      const retried =
        (task.state.checkpoint as { retried?: boolean } | undefined)
          ?.retried === true;
      const { record, message } = await answerIn(runtime, retried, context);
      let report = reportOf(
        record,
        message,
        true,
        workers.limitOf(task.input.child),
      );
      // Core grades a finished answer against the child's tool calls. A failed grade sends it back once, with the
      // failure named; the second answer goes to the parent, with Core's note when it still fails.
      const grade =
        report.failed || report.asks
          ? undefined
          : await workers.grade(task.input.child, report.text, retried);
      if (
        grade?.retry !== undefined &&
        !retried &&
        (await sendBack(runtime, task.input.child, grade.retry, context))
      )
        return;
      if (grade?.note !== undefined)
        report = { ...report, text: `${report.text}\n\n${grade.note}` };
      // A worker taking turns for a folder outside git lets the next one start.
      endTurn(String(task.input.anchor));
      const branch = await branchLine(
        task.input.child,
        !report.failed && !report.asks,
      );
      const outcome = report.failed
        ? ("stopped" as const)
        : report.asks
          ? ("questions" as const)
          : ("answered" as const);
      const added = await workers.finished(
        Number(runtime.conversationId),
        report.text,
        report.failed,
      );
      const body = `${report.text}${branch}${added}`;
      const text = report.asks ? `${body}\n\n${ANSWER_HOW}` : body;
      // An aborted submission that never reached the child is not another failed run.
      const cancelledBeforeStart =
        record?.type === "input" &&
        record.status === "unanswered" &&
        record.reason === "aborted" &&
        record.entry === undefined;
      if (!cancelledBeforeStart)
        await workers.asking(task.input.child, report.asks);
      const told = {
        ...{ parentId: runtime.conversationId, childId: task.input.child },
        ...{ text: report.text, outcome },
      };
      const waited = await runtime.readSignal(AgentWaited, "waited", context);
      if (waited?.kind === "value") {
        // Settle before the reporter becomes terminal, so a crash cannot strand the row after delivery.
        if (!cancelledBeforeStart)
          await workers.reported({
            ...told,
            key: `agent-report:${runtime.taskId}`,
            deliveredToWaiter: true,
          });
        const waiter = waited.value.taskId as TaskId;
        if (await takenBy(runtime, waiter, text, context)) return;
      }
      if (!cancelledBeforeStart) {
        // Steered inputs answered by one generation share an answer entry and should report only once.
        const requestId =
          record?.type === "input" && record.status === "done"
            ? `agent-answer:${task.input.child}:${record.answer}`
            : `agent-report:${runtime.taskId}`;
        const parent = await runtime.conversation(
          runtime.conversationId,
          context,
        );
        await parent?.submit(
          {
            type: "input",
            ...agentInput(
              `Background agent ${task.input.anchor} ${report.failed ? "stopped without finishing" : report.asks ? "has questions" : "answered"}:\n\n${text}`,
              fromChild(task.input.child),
            ),
            requestId,
            whenBusy: "followUp",
          },
          context,
        );
        await workers.reported({ ...told, key: requestId });
      }
      await runtime.commit(
        () => ({
          status: "terminal",
          outcome: { status: "completed", result: text },
        }),
        context,
      );
    },
  },
  abort: (_task, runtime, context) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    ),
});

type AnchorState = { phase: "start" } | { phase: "stop"; child: number };

/** Ends a child: aborts its run and the messages still waiting on it. */
async function endChild(
  runtime: Pick<
    TaskRuntime<unknown, never, unknown, object>,
    "conversationId" | "ownedTasks" | "abortOwned" | "conversation"
  >,
  child: number | undefined,
  context: Context,
) {
  for (const owned of await runtime.ownedTasks(context))
    await runtime.abortOwned(owned.id, context);
  if (child === undefined) return;
  const handle = await runtime.conversation(child as ConversationId, context);
  await handle?.abort(context);
  await workers.close(child);
  // Its open work row ends with it; one that already reported has none left to close.
  await workers.reported({
    key: `agent-stopped:${child}`,
    parentId: runtime.conversationId,
    childId: child,
    text: "Stopped before it finished.",
    outcome: "stopped",
    deliveredToWaiter: true,
  });
}

/** Owns one background agent's child conversation, from its spawn until it is stopped. */
export const Anchor = defineTask<
  Cast & { task: string; ownerRequest?: OwnerRequest },
  AnchorState,
  null
>({
  name: ANCHOR_TASK,
  version: 1,
  initial: () => ({ phase: "start" }),
  phases: {
    start: async (task, runtime, context) => {
      let child: number | undefined;
      // Made before the child, so it starts in it; the task's id names it, so a rerun of this phase reuses it.
      const checkout = await agentDefs.checkout(
        runtime.conversationId,
        String(runtime.taskId),
      );
      const outcome = await runtime.commit(async (tx) => {
        const created = await createChild(
          tx,
          runtime.conversationId,
          runtime.taskId,
          childLacks.tools,
          task.input,
          checkout,
        );
        child = Number(created);
        await tx.createTask(
          AgentMessage,
          {
            anchor: Number(runtime.taskId),
            child: child,
            text: withPreface(task.input.task),
            mode: "followUp" as const,
            ...(task.input.ownerRequest === undefined
              ? {}
              : { ownerRequest: task.input.ownerRequest }),
          },
          { ownership: { kind: "task", taskId: runtime.taskId } },
        );
        return {
          status: "sleeping",
          checkpoint: { phase: "stop", child },
          signals: [AgentStop.key("stop")],
        };
      }, context);
      // A coordinator's agent becomes a worker conversation in the sidebar; anything else's stays internal.
      if (child !== undefined)
        await workers.register(
          runtime.conversationId,
          child,
          task.input.task,
          checkout,
          task.input,
        );
      return outcome;
    },
    stop: async (task, runtime, context) => {
      await endChild(runtime, task.state.checkpoint.child, context);
      endTurn(String(runtime.taskId));
      await runtime.commit(
        () => ({
          status: "terminal",
          outcome: { status: "completed", result: null },
        }),
        context,
      );
    },
  },
  abort: async (task, runtime, context) => {
    const checkpoint = task.state.checkpoint as Partial<{ child: number }>;
    await endChild(runtime, checkpoint.child, context);
    await runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    );
  },
});

type AnyTask = TaskRecord<JsonValue, JsonValue, unknown>;

export const live = (task: AnyTask) =>
  task.state.status !== "terminal" && task.state.status !== "completing";

export const childOf = (task: AnyTask): number | undefined => {
  const checkpoint = (task.state as { checkpoint?: { child?: number } })
    .checkpoint;
  return checkpoint?.child;
};

/** Whether a background agent still runs: its anchor task is live. */
export function agentLive(task: AnyTask | undefined): boolean {
  return task?.kind === ANCHOR_TASK && live(task);
}
