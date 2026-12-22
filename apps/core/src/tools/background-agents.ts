// Background agents, one of the three ways the `agent` tool (agent.ts) runs a task, after Durable's example 22: it
// spawns a child conversation that keeps working
// while this one goes on, then messages it, waits for it, stops it, or lists them. Each child is owned by a background
// anchor task, so the parent's Stop and idle waits never reach it; Stop on the anchor (the Agents panel, or the tool's
// `stop`) ends it and its child. Each message is a background reporter task owned by the anchor: it sends the message,
// sleeps until the child answers, then posts the answer back to the parent as a follow-up, unless a `wait` already
// took it. Request IDs keep a restart from sending a message or a report twice. Durable's README, "Abort and Subagents".

import {
  agentDefs,
  agentRole,
  branchLine,
  findAgent,
  workers,
} from "../agents/use.ts";
import { endTurn } from "../conversation/folder-lock.ts";
import type { Context } from "../engine/chord-context.ts";
import type { JsonValue } from "../engine/chord-json.ts";
import type { ToolExecutionApi } from "../engine/durable.ts";
import {
  type ConversationId,
  defineSignal,
  defineTask,
  defineTool,
  SubmissionSettled,
  type TaskId,
  type TaskRecord,
  type TaskRuntime,
  type ToolExecutionResult,
} from "../engine/durable.ts";
import { bool, num, obj, oneOf, opt, str } from "../engine/schema.ts";
import { workerDecisions } from "./ask.ts";
import {
  type AnswerMessage,
  agentInput,
  createChild,
  fromChild,
  fromParent,
  hasOpenQuestions,
  NO_OWNER_REQUEST,
  type OwnerRequest,
  readOwnerRequest,
  reportOf,
  withPreface,
} from "./child-agent.ts";
import { withoutStarters } from "./subagent.ts";

export const BACKGROUND_TOOL = "background_agent";
export const ANCHOR_TASK = "workstation.agent";
export const MESSAGE_TASK = "workstation.agent-message";

/** Wakes an anchor to end itself and its child. */
const AgentStop = defineSignal({
  name: "workstation.agent-stop",
  version: 1,
  schema: obj({}),
});
/** Tells a reporter which call will collect its result instead of receiving a follow-up. */
const AgentWaited = defineSignal({
  name: "workstation.agent-waited",
  version: 1,
  schema: obj({ taskId: num() }),
});
/** What a report with open questions ends with: how the delegator answers. */
const ANSWER_HOW =
  "It is waiting on you. Answer it with the agent tool's message action, or ask the owner with ask_human first when the decision is theirs.";

type MessageInput = {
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

/** One message to a child, and its answer reported back. The result is the answer's text. */
export const AgentMessage = defineTask<
  MessageInput,
  // `retried`: Core sent the child back once because its report failed the grade; its second answer is final.
  { phase: "send" } | { phase: "report"; retried?: boolean },
  string
>({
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
      // Sent by the agent of the conversation that owns this task: the one that spawned the child.
      await child.submit(
        {
          type: "input",
          ...agentInput(
            task.input.text,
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
      let report = reportOf(record, message, true);
      // Steered inputs can share one answer: delivery by wait or by inbox must have the same work identity.
      const settlementKey =
        record?.type === "input" && record.status === "done"
          ? `agent-answer:${task.input.child}:${record.answer}`
          : `agent-report:${runtime.taskId}`;
      // Core grades a finished answer against the child's tool calls. A failed grade sends it back once, with the
      // failure named; the second answer goes to the parent, with Core's note when it still fails.
      const initial = retried
        ? await runtime.readSignal(SubmissionSettled, "answered", context)
        : settled;
      const original = initial?.kind === "value" ? initial.value : undefined;
      const range =
        original?.type === "input" &&
        original.status === "done" &&
        record?.type === "input" &&
        record.status === "done"
          ? { start: original.entry, end: record.answer }
          : undefined;
      const grade =
        report.failed || report.asks
          ? undefined
          : await workers.grade(task.input.child, report.text, retried, {
              ...(range === undefined ? {} : { range }),
              settlementKey,
            });
      if (grade?.retry !== undefined && !retried) {
        const child = await runtime.conversation(
          task.input.child as ConversationId,
          context,
        );
        if (child !== undefined) {
          await child.submit(
            {
              type: "input",
              ...agentInput(grade.retry, fromParent(runtime.conversationId)),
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
          return;
        }
      }
      if (grade?.note !== undefined)
        report = { ...report, text: `${report.text}\n\n${grade.note}` };
      // A worker taking turns for a folder outside git lets the next one start.
      endTurn(String(task.input.anchor));
      const body = `${report.text}${branchLine(task.input.child)}`;
      const text = report.asks ? `${body}\n\n${ANSWER_HOW}` : body;
      // An aborted submission that never reached the child is not another failed run.
      const cancelledBeforeStart =
        record?.type === "input" &&
        record.status === "unanswered" &&
        record.reason === "aborted" &&
        record.entry === undefined;
      if (!cancelledBeforeStart)
        await workers.asking(task.input.child, report.asks);
      const waited = await runtime.readSignal(AgentWaited, "waited", context);
      if (waited?.kind === "value") {
        const waiter = waited.value.taskId as TaskId;
        // Settle before the reporter becomes terminal, so a crash cannot strand the row after delivery.
        if (!cancelledBeforeStart)
          await workers.reported({
            key: `agent-report:${runtime.taskId}`,
            settlementKey,
            parentId: runtime.conversationId,
            childId: task.input.child,
            text: report.text,
            outcome: report.failed
              ? "stopped"
              : report.asks
                ? "questions"
                : "answered",
            deliveredToWaiter: true,
          });
        // A live waiter collects the reporter's terminal outcome. A failed or stopped waiter leaves the report to the parent.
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
        if (taken) return;
      }
      if (!cancelledBeforeStart) {
        // Steered inputs answered by one generation share an answer entry and should report only once.
        const legacyKey = `agent-report:${runtime.taskId}`;
        const key =
          record?.type === "input" && record.status === "done"
            ? `agent-answer:${task.input.child}:${record.answer}`
            : legacyKey;
        const parent = await runtime.conversation(
          runtime.conversationId,
          context,
        );
        let requestId = key;
        if (key !== legacyKey)
          await runtime.commit(async (tx) => {
            const previous = await tx.submissionByRequest(
              runtime.conversationId,
              legacyKey,
            );
            requestId = previous === undefined ? key : legacyKey;
            return undefined;
          }, context);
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
        await workers.reported({
          key: requestId,
          settlementKey,
          parentId: runtime.conversationId,
          childId: task.input.child,
          text: report.text,
          outcome: report.failed
            ? "stopped"
            : report.asks
              ? "questions"
              : "answered",
        });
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
    "ownedTasks" | "abortOwned" | "conversation"
  >,
  child: number | undefined,
  context: Context,
) {
  for (const owned of await runtime.ownedTasks(context))
    await runtime.abortOwned(owned.id, context);
  if (child === undefined) return;
  const handle = await runtime.conversation(child as ConversationId, context);
  await handle?.abort(context);
}

/** Owns one background agent's child conversation, from its spawn until it is stopped. */
export const Anchor = defineTask<
  { task: string; role?: string; ownerRequest?: OwnerRequest },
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
          withoutStarters(),
          task.input.role,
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

const reply = (text: string, isError = false): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  ...(isError ? { isError: true } : {}),
});

type AnyTask = TaskRecord<JsonValue, JsonValue, unknown>;
const live = (task: AnyTask) =>
  task.state.status !== "terminal" && task.state.status !== "completing";
const childOf = (task: AnyTask): number | undefined => {
  const checkpoint = (task.state as { checkpoint?: { child?: number } })
    .checkpoint;
  return checkpoint?.child;
};

/** Not offered to the model by this name: `agent` calls its `execute` with its own call. */
export const backgroundAgentTool = defineTool({
  name: BACKGROUND_TOOL,
  description:
    "Run agents in the background while you go on. spawn: start one on a self-contained task (it sees only what you write); its answer comes back to you as a message. message: send one more message to an agent (steer to change what it is doing now). wait: wait for an agent's pending answers and get them here instead. stop: end an agent. list: the agents of this conversation.",
  parameters: obj({
    action: oneOf(["spawn", "message", "wait", "stop", "list"]),
    task: opt(str({ description: "spawn: the whole task." })),
    agent: opt(
      str({
        description:
          "spawn: the name of an agent from the agents list, to play its role.",
      }),
    ),
    id: opt(num({ description: "message, wait, stop: the agent's ID." })),
    text: opt(str({ description: "message: what to send." })),
    steer: opt(bool({ description: "message: change what it is doing now." })),
    forwardOwnerRequest: opt(bool()),
  }),
  replay: "safe",
  async execute(args, api, context) {
    const ownerRequest =
      args.forwardOwnerRequest === true &&
      (args.action === "spawn" || args.action === "message")
        ? await readOwnerRequest(api, context)
        : undefined;
    if (
      args.forwardOwnerRequest === true &&
      (args.action === "spawn" || args.action === "message") &&
      ownerRequest === undefined
    )
      return reply(NO_OWNER_REQUEST, true);
    const anchorOf = async (id: number | undefined) => {
      if (id === undefined) return undefined;
      const found = await api.getTask(id as TaskId, context);
      return found?.kind === ANCHOR_TASK &&
        found.conversationId === api.conversationId &&
        live(found)
        ? found
        : undefined;
    };
    switch (args.action) {
      case "spawn": {
        if (args.task === undefined || args.task.trim() === "")
          return reply("Give the task.", true);
        let role: string | undefined;
        if (args.agent !== undefined) {
          const found = findAgent(
            await agentDefs.lookup(api.conversationId),
            args.agent,
          );
          if ("error" in found) return reply(found.error, true);
          role = agentRole(found.agent);
        }
        const id = await api.createTask(
          Anchor,
          {
            task: args.task,
            ...(role === undefined ? {} : { role }),
            ...(ownerRequest === undefined ? {} : { ownerRequest }),
          },
          {
            ownership: { kind: "conversation" },
            background: true,
            key: "anchor",
          },
          context,
        );
        return reply(
          `Background agent ${id} queued. Its answer comes back to you as a message; wait gets it here instead.`,
        );
      }
      case "message": {
        const anchor = await anchorOf(args.id);
        const child = anchor === undefined ? undefined : childOf(anchor);
        if (anchor === undefined || child === undefined)
          return reply(`No running background agent ${args.id}.`, true);
        if (args.text === undefined || args.text.trim() === "")
          return reply("Give the text.", true);
        await api.createTask(
          AgentMessage,
          {
            anchor: Number(anchor.id),
            child,
            text: args.text,
            mode: (args.steer === true
              ? "steer"
              : "followUp") as MessageInput["mode"],
            ...(ownerRequest === undefined ? {} : { ownerRequest }),
          },
          { ownership: { kind: "task", taskId: anchor.id }, key: "message" },
          context,
        );
        return reply(
          `Queued a message for background agent ${anchor.id}. Delivery and execution are separate; its answer comes back to you as a message.`,
        );
      }
      case "wait": {
        const checkpoint = api.checkpoint as
          | { waiting: number[]; joined?: boolean }
          | undefined;
        const join = async (waiting: number[]) => {
          const joinTask = await api.createTask(
            AgentJoin,
            { reporters: waiting },
            { ownership: { kind: "task", taskId: api.taskId }, key: "join" },
            context,
          );
          return {
            kind: "wait" as const,
            on: [joinTask],
            policy: "allSettled" as const,
            checkpoint: { waiting, joined: true },
          };
        };
        if (checkpoint !== undefined) {
          // A wait already parked by an older Core can switch to the task join on its next wake.
          if (!checkpoint.joined) return join(checkpoint.waiting);
          const answers: string[] = [];
          for (const id of checkpoint.waiting) {
            const done = await api.getTask(id as TaskId, context);
            const outcome = (
              done?.state as { outcome?: { status: string; result?: unknown } }
            )?.outcome;
            answers.push(
              outcome?.status === "completed"
                ? String(outcome.result)
                : `(${outcome?.status ?? "gone"})`,
            );
          }
          return reply(answers.join("\n\n---\n\n"));
        }
        const anchor = await anchorOf(args.id);
        if (anchor === undefined)
          return reply(`No running background agent ${args.id}.`, true);
        const pending = await api.commit(async (tx) => {
          const messages = (
            await tx.scanTasks(
              { conversationId: api.conversationId, kind: MESSAGE_TASK },
              200,
            )
          ).items.filter(
            (task) =>
              live(task) &&
              (task.input as MessageInput).anchor === Number(anchor.id),
          );
          for (const message of messages)
            await tx.signal(message.id, AgentWaited, "waited", {
              taskId: Number(api.taskId),
            });
          return messages.map((message) => Number(message.id));
        }, context);
        if (pending.length === 0)
          return reply(`Background agent ${anchor.id} has nothing pending.`);
        return join(pending);
      }
      case "stop": {
        const anchor = await anchorOf(args.id);
        if (anchor === undefined)
          return reply(`No running background agent ${args.id}.`, true);
        await api.commit(
          (tx) => tx.signal(anchor.id, AgentStop, "stop", {}),
          context,
        );
        return reply(`Background agent ${anchor.id} is stopping.`);
      }
      case "list": {
        const list = await api.commit(async (tx) => {
          const anchors = await tx.scanTasks(
            {
              conversationId: api.conversationId,
              kind: ANCHOR_TASK,
              order: "descending",
            },
            50,
          );
          const reporters = await tx.scanTasks(
            {
              conversationId: api.conversationId,
              kind: MESSAGE_TASK,
              order: "descending",
            },
            200,
          );
          const active = new Map<number, { queued: number; running: number }>();
          const blocked = new Map<number, boolean>();
          for (const reporter of reporters.items) {
            const { anchor, child } = reporter.input as MessageInput;
            if (reporter.state.status === "terminal") {
              if (!blocked.has(anchor)) {
                const result = reporter.state.outcome;
                blocked.set(
                  anchor,
                  result.status === "completed" &&
                    typeof result.result === "string" &&
                    hasOpenQuestions(result.result),
                );
              }
              continue;
            }
            if (!live(reporter)) continue;
            const counts = active.get(anchor) ?? { queued: 0, running: 0 };
            const submission = await tx.submissionByRequest(
              child as ConversationId,
              `agent-message:${reporter.id}`,
            );
            if (submission?.status === "placed") counts.running++;
            else if (submission === undefined || submission.status === "queued")
              counts.queued++;
            active.set(anchor, counts);
          }
          return anchors.items.map((anchor) => {
            const { queued, running } = active.get(Number(anchor.id)) ?? {
              queued: 0,
              running: 0,
            };
            let status = "idle";
            if (!live(anchor)) status = "ended";
            else if (running > 0)
              status = queued > 0 ? `running (${queued} queued)` : "running";
            else if (queued > 0 || childOf(anchor) === undefined)
              status = "queued";
            else if (blocked.get(Number(anchor.id))) status = "blocked";
            return `${anchor.id}: ${status} · ${(anchor.input as { task: string }).task.slice(0, 120)}`;
          });
        }, context);
        return reply(
          list.length === 0 ? "No background agents." : list.join("\n"),
        );
      }
    }
  },
});

/** The most recent finished report of a background agent, or undefined while none finished. */
async function lastReport(
  api: ToolExecutionApi,
  anchor: number,
  context: Context,
): Promise<{ text: string; live: boolean } | undefined> {
  return api.commit(async (tx) => {
    const reporters = await tx.scanTasks(
      {
        conversationId: api.conversationId,
        kind: MESSAGE_TASK,
        order: "descending",
      },
      200,
    );
    let pending = false;
    for (const reporter of reporters.items) {
      if ((reporter.input as MessageInput).anchor !== anchor) continue;
      if (live(reporter)) {
        pending = true;
        continue;
      }
      const outcome =
        reporter.state.status === "terminal"
          ? reporter.state.outcome
          : undefined;
      return outcome?.status === "completed" &&
        typeof outcome.result === "string"
        ? { text: outcome.result, live: pending }
        : { text: "", live: pending };
    }
    return undefined;
  }, context);
}

// A coordinator's `ask_human` with `agent` links the owner's decision to that agent's wait (ask.ts).
workerDecisions.link = async (api, anchorId, context) => {
  const anchor = await api.getTask(anchorId as TaskId, context);
  const child =
    anchor?.kind === ANCHOR_TASK &&
    anchor.conversationId === api.conversationId &&
    live(anchor)
      ? childOf(anchor)
      : undefined;
  if (anchor === undefined || child === undefined)
    return `No running background agent ${anchorId} of yours to link this question to.`;
  const report = await lastReport(api, anchorId, context);
  if (report === undefined || report.live || !hasOpenQuestions(report.text))
    return `Background agent ${anchorId} is not waiting on a question: link a question only to an agent whose last report asks one.`;
  return { anchor: anchorId, child };
};

/**
 * The message that hands a worker the owner's decision on the question it reported, from the coordinator that asked
 * it. `key` names the question, so Core can tell whether the decision was already sent.
 */
export function decisionMessage(
  link: { anchor: number; child: number },
  decision: { conversationId: number; text: string },
  key?: string,
): MessageInput {
  return {
    anchor: link.anchor,
    child: link.child,
    text: `The owner answered the question you reported. ${decision.text}\nContinue from here within that decision.`,
    mode: "followUp",
    // Core's own record of the owner's answer, which only the owner can give: the worker may rely on it.
    ownerRequest: {
      conversationId: decision.conversationId,
      text: `The owner's answer on Workstation's question card. ${decision.text}`,
    },
    ...(key === undefined ? {} : { decision: key }),
  };
}

/** Whether a background agent still runs: its anchor task is live. */
export function agentLive(task: AnyTask | undefined): boolean {
  return task?.kind === ANCHOR_TASK && live(task);
}

workerDecisions.forward = async (api, link, decision, context) => {
  await api.createTask(
    AgentMessage,
    decisionMessage(link, decision),
    {
      ownership: { kind: "task", taskId: link.anchor as TaskId },
      key: "decision",
    },
    context,
  );
};
