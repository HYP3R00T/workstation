// The durable side of a background command: a task of its conversation, so it is in Activity with Stop, ends when the
// conversation is deleted, and tells the agent when it ends. The process itself is Core's (process.ts): the task sleeps
// meanwhile and holds nothing. A restart ends the process, never starts it again, and wakes no agent.
import { provenance } from "@workstation/protocol";
import { given } from "../../../base/shared/given.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineSignal,
  defineTask,
  type Task,
  type ToolExecutionApi,
} from "../../../models/engine/durable.ts";
import { obj, str } from "../../../models/engine/schema.ts";
import { agentInput } from "../agent/child.ts";
import type { CommandRecord, Commands } from "./process.ts";

export const COMMAND_TASK = "workstation.command";

export const CommandEnded = defineSignal({
  name: "workstation.command-ended",
  version: 1,
  schema: obj({ how: str() }),
});

type CommandInput = {
  command: string;
  /** What bash runs, where that is not the command as it is shown. */
  run?: string;
  cwd: string;
  timeoutMs?: number;
};
type CommandState = { phase: "start" } | { phase: "ended" };
export type CommandTask = Task<CommandInput, CommandState, null, object>;

/** How it stands, in words: "running for 40 s", "ended with exit code 0 after 3 min". */
export function outcomeOf(record: CommandRecord): string {
  const took = span((record.endedAt ?? Date.now()) - record.startedAt);
  switch (record.how) {
    case undefined:
      return `running for ${took}`;
    case "exited":
      return `ended with exit code ${record.code} after ${took}`;
    case "timeout":
      return `was stopped by its time limit after ${took}`;
    case "stopped":
      return `was stopped after ${took}`;
    case "core":
      break;
  }
  return "ended when Workstation stopped or restarted";
}

function span(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 120) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

export function commandTask(
  commands: Commands,
  options: {
    env: (conversationId: number) => Readonly<Record<string, string>>;
    /** Takes secrets out of what is quoted to the agent. */
    mask: (text: string) => string;
    /** Told once a conversation was sent a message. */
    told: (conversationId: number) => void;
  },
): CommandTask {
  return defineTask<CommandInput, CommandState, null>({
    name: COMMAND_TASK,
    version: 1,
    initial: () => ({ phase: "start" }),
    phases: {
      start: async (task, runtime, context) => {
        const id = Number(runtime.taskId);
        const conversationId = Number(runtime.conversationId);
        const { command, run, cwd, timeoutMs } = task.input;
        const record = commands.start(id, {
          conversationId,
          command,
          cwd,
          env: options.env(conversationId),
          ...given({ run, timeoutMs }),
        });
        await runtime.commit(
          () => ({
            status: "sleeping",
            checkpoint: { phase: "ended" },
            signals: [CommandEnded.key("ended")],
            // It ended before this was stored, and its signal may have found no one: look again at once.
            ...(record.endedAt === undefined ? {} : { until: runtime.now() }),
          }),
          context,
        );
      },
      ended: async (_task, runtime, context) => {
        const record = commands.get(Number(runtime.taskId));
        if (
          record !== undefined &&
          record.awaited !== true &&
          (record.how === "exited" || record.how === "timeout")
        ) {
          const { text } = await commands.read(record.id, 20);
          const conversation = await runtime.conversation(
            runtime.conversationId,
            context,
          );
          await conversation?.submit(
            {
              type: "input",
              ...agentInput(
                `Background command ${record.id} ${outcomeOf(record)}: ${options.mask(record.command)}\n\n${text.trim() === "" ? "It printed nothing." : `Its last lines:\n${options.mask(text)}`}`,
                provenance({ kind: "system", id: "command" }, "notice"),
              ),
              requestId: `command-ended:${runtime.taskId}`,
              whenBusy: "followUp",
            },
            context,
          );
          options.told(record.conversationId);
        }
        await runtime.commit(
          () => ({
            status: "terminal",
            outcome: { status: "completed", result: null },
          }),
          context,
        );
      },
    },
    abort: async (_task, runtime, context) => {
      await commands.stop(Number(runtime.taskId));
      await runtime.commit(
        () => ({ status: "terminal", outcome: { status: "aborted" } }),
        context,
      );
    },
  });
}

/** Starts one as a task of the conversation, for a tool to return at once. */
export async function inBackground(
  task: CommandTask,
  input: CommandInput,
  api: ToolExecutionApi,
  context: Context,
) {
  const id = await api.createTask(
    task,
    input,
    {
      ownership: { kind: "conversation" },
      background: true,
      abandonOnRestart: false,
      key: "command",
    },
    context,
  );
  const said = `Started in the background as command ${id}.`;
  return {
    output: [{ type: "text" as const, text: said }],
    structuredOutput: { output: said, truncated: false, exitCode: 0 },
  };
}
