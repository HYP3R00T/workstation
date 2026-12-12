// Background agents, after Durable's example 22: `background_agent` spawns a child conversation that keeps working
// while this one goes on, then messages it, waits for it, stops it, or lists them. Each child is owned by a background
// anchor task, so the parent's Stop and idle waits never reach it; Stop on the anchor (the Agents panel, or the tool's
// `stop`) ends it and its child. Each message is a background reporter task owned by the anchor: it sends the message,
// sleeps until the child answers, then posts the answer back to the parent as a follow-up, unless a `wait` already
// took it. Request IDs keep a restart from sending a message or a report twice. Durable's README, "Abort and Subagents".

import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import {
  type ConversationId,
  configure,
  defineSignal,
  defineTask,
  defineTool,
  SubmissionSettled,
  type TaskId,
  type TaskRecord,
  type TaskRuntime,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";
import { bool, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import {
  agentDefs,
  agentTask,
  childChange,
  findAgent,
  personaOf,
  workers,
} from "../agents/use.ts";
import { adminTools } from "./admin.ts";
import { askTool } from "./ask.ts";
import { subagentTool, textOf, withPreface } from "./subagent.ts";

export const BACKGROUND_TOOL = "background_agent";
export const ANCHOR_TASK = "workstation.agent";
export const MESSAGE_TASK = "workstation.agent-message";

/** Wakes an anchor to end itself and its child. */
const AgentStop = defineSignal({
  name: "workstation.agent-stop",
  version: 1,
  schema: obj({}),
});
/** Tells a reporter that the call `taskId` waits for its answer, so it wakes that call instead of posting it. */
const AgentWaited = defineSignal({
  name: "workstation.agent-waited",
  version: 1,
  schema: obj({ taskId: num() }),
});
/** Wakes a waiting call: one reporter's answer is in. */
const AgentAnswered = defineSignal({
  name: "workstation.agent-answered",
  version: 1,
  schema: obj({}),
});
/** A waiting call looks again this often, in case an answer came just before it asked. */
const WAIT_RECHECK_MS = 60_000;

type MessageInput = {
  anchor: number;
  child: number;
  text: string;
  mode: "steer" | "followUp";
};

/** One message to a child, and its answer reported back. The result is the answer's text. */
export const AgentMessage = defineTask<
  MessageInput,
  { phase: "send" } | { phase: "report" },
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
      await child.submit(
        {
          type: "input",
          content: task.input.text,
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
      const settled = await runtime.readSignal(
        SubmissionSettled,
        "answered",
        context,
      );
      let text = "(it ended without an answer)";
      if (
        settled?.kind === "value" &&
        settled.value.status === "done" &&
        settled.value.type === "input"
      ) {
        const answer = settled.value.answer;
        let content: unknown;
        // The answer is in the child, which the task's own entry reads cannot see; a transaction reads any entry.
        await runtime.commit(async (tx) => {
          content = (await tx.entry(answer))?.model?.[0]?.content;
          return undefined;
        }, context);
        text = textOf(content).trim() || "(no text in its answer)";
      }
      const waited = await runtime.readSignal(AgentWaited, "waited", context);
      if (waited?.kind === "value") {
        const waiter = waited.value.taskId as TaskId;
        await runtime.commit(async (tx) => {
          await tx.signal(
            waiter,
            AgentAnswered,
            `answer-${runtime.taskId}`,
            {},
          );
          return {
            status: "terminal",
            outcome: { status: "completed", result: text },
          };
        }, context);
        return;
      }
      {
        const parent = await runtime.conversation(
          runtime.conversationId,
          context,
        );
        await parent?.submit(
          {
            type: "input",
            content: `Background agent ${task.input.anchor} answered:\n\n${text}`,
            requestId: `agent-report:${runtime.taskId}`,
            whenBusy: "followUp",
          },
          context,
        );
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
export const Anchor = defineTask<{ task: string }, AnchorState, null>({
  name: ANCHOR_TASK,
  version: 1,
  initial: () => ({ phase: "start" }),
  phases: {
    start: async (task, runtime, context) => {
      let child: number | undefined;
      const outcome = await runtime.commit(async (tx) => {
        // A copy of this conversation's agent without subagents, background agents or questions for the owner.
        const created = await tx.createConversation({
          ownership: { kind: "task", taskId: runtime.taskId },
        });
        child = Number(created.id);
        await configure(
          tx,
          created.id,
          childChange(runtime.conversationId, [
            subagentTool,
            askTool,
            backgroundAgentTool,
            ...adminTools,
          ]),
        );
        await tx.createTask(
          AgentMessage,
          {
            anchor: Number(runtime.taskId),
            child: Number(created.id),
            text: withPreface(task.input.task),
            mode: "followUp" as const,
          },
          { ownership: { kind: "task", taskId: runtime.taskId } },
        );
        return {
          status: "sleeping",
          checkpoint: { phase: "stop", child: Number(created.id) },
          signals: [AgentStop.key("stop")],
        };
      }, context);
      // A coordinator's agent becomes a worker conversation in the sidebar; anything else's stays internal.
      if (child !== undefined)
        await workers.register(runtime.conversationId, child, task.input.task);
      return outcome;
    },
    stop: async (task, runtime, context) => {
      await endChild(runtime, task.state.checkpoint.child, context);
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
  }),
  replay: "safe",
  async execute(args, api, context) {
    const anchors = () =>
      api.commit(
        async (tx) =>
          (
            await tx.scanTasks(
              {
                conversationId: api.conversationId,
                kind: ANCHOR_TASK,
                order: "descending",
              },
              50,
            )
          ).items,
        context,
      );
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
        let task = args.task;
        if (args.agent !== undefined) {
          const found = findAgent(
            await agentDefs.lookup(api.conversationId),
            args.agent,
          );
          if ("error" in found) return reply(found.error, true);
          task = agentTask(
            found.agent,
            args.task,
            personaOf(
              found.agent,
              await agentDefs.personas(api.conversationId),
            ),
          );
        }
        const id = await api.createTask(
          Anchor,
          { task },
          {
            ownership: { kind: "conversation" },
            background: true,
            key: "anchor",
          },
          context,
        );
        return reply(
          `Background agent ${id} started. Its answer comes back to you as a message; wait gets it here instead.`,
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
          },
          { ownership: { kind: "task", taskId: anchor.id }, key: "message" },
          context,
        );
        return reply(
          `Sent to background agent ${anchor.id}. Its answer comes back to you as a message.`,
        );
      }
      case "wait": {
        // Parks until every pending message's answer is in: each reporter wakes the call, and it looks again
        // every minute in case one answered just before it asked.
        const park = (waiting: number[]) => ({
          kind: "sleep" as const,
          until: api.now() + WAIT_RECHECK_MS,
          signals: waiting.map((id) => AgentAnswered.key(`answer-${id}`)),
          checkpoint: { waiting },
        });
        const waiting = (api.checkpoint as { waiting?: number[] } | undefined)
          ?.waiting;
        if (waiting !== undefined) {
          const answers: string[] = [];
          for (const id of waiting) {
            const done = await api.getTask(id as TaskId, context);
            if (done !== undefined && live(done)) return park(waiting);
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
        return park(pending);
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
        const all = await anchors();
        if (all.length === 0) return reply("No background agents.");
        return reply(
          all
            .map(
              (task) =>
                `${task.id}: ${live(task) ? "running" : "ended"} · ${(task.input as { task: string }).task.slice(0, 120)}`,
            )
            .join("\n"),
        );
      }
    }
  },
});
