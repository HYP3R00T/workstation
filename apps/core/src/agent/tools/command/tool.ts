// Shell commands. `bash` is Durable's own, with a time limit where it had none, and `background`, which starts the
// command as a task of the conversation (task.ts) and returns at once. `commands` lists, reads and stops those.
import type { AbilityCard } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import {
  type BashExecution,
  type BashToolInput,
  createBashTool,
} from "../../../models/engine/durable-tools.ts";
import {
  bool,
  num,
  obj,
  oneOf,
  opt,
  str,
} from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { whyReadOnly } from "../../../safety/fence/reach.ts";
import { whyBoxed } from "../../../safety/fence/sandbox.ts";
import { withCard } from "../card.ts";
import type { CommandRecord, Commands } from "./process.ts";
import { type CommandTask, inBackground, outcomeOf } from "./task.ts";

/** How long a command may hold up a turn, unless the agent gives it longer. */
export const LIMIT_SECONDS = 600;
const COMMANDS_TOOL = "commands";

const BASH_CARD: AbilityCard = {
  use: "Running programs, tests and git, and searching in the folder.",
  avoid:
    "Reading or changing one file: read says what it left out, and edit fails when the text is not as you thought, where a command may cut or change it without a word.",
  with: ["read", "edit", "commands", "wait"],
};
const COMMANDS_CARD: AbilityCard = {
  use: "Reading or stopping a command that bash left running.",
  avoid: "Starting one: that is bash. Waiting for its end: wait.",
  with: ["bash", "wait"],
};

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

const line = (record: CommandRecord) =>
  `${record.id}  ${outcomeOf(record)}  ${record.command.replace(/\s+/g, " ").slice(0, 200)}`;

type CommandOptions = {
  /** The owner's secrets for a conversation, put in the shell's environment. */
  env: (conversationId: number) => Readonly<Record<string, string>>;
  mask: (text: string) => string;
  /** Told once a conversation was sent a message. */
  told: (conversationId: number) => void;
  /** A shorter-output form of a command (rtk). */
  shorten?: ((command: string) => Promise<string | undefined>) | undefined;
};

export function commandsGroup(
  commands: Commands,
  options: CommandOptions,
  task: CommandTask,
): ToolGroupEntry {
  const bash = createBashTool({
    prepare: async (execution: BashExecution, api: ToolExecutionApi) => {
      Object.assign(execution.env, options.env(Number(api.conversationId)));
      const shorter = await options.shorten?.(execution.command);
      execution.command = shorter ?? execution.command;
    },
  });
  const shell = {
    ...bash,
    description: withCard(
      bash.description.replace(
        "Optionally provide a timeout in seconds.",
        `Search that file instead of running the command again. Each call is a new shell in that directory: a \`cd\` or an \`export\` is gone in the next one, so join steps with \`&&\`, or use whole paths. Nobody can answer a question it asks: give the option that skips it. It is stopped after ${LIMIT_SECONDS} seconds unless \`timeout\` says otherwise, and what it left running ends with it. Set \`background\` for a server, a watcher or a long build: it goes on while you work, \`${COMMANDS_TOOL}\` reads its output, and you are told when it ends.`,
      ),
      BASH_CARD,
    ),
    parameters: obj(
      {
        command: str({ description: "Bash command to execute" }),
        description: opt(
          str({
            description:
              "What it is for, in a few plain words, for the person who follows the work",
          }),
        ),
        timeout: opt(num({ description: "Timeout in seconds" })),
        background: opt(
          bool({ description: "Start it and return at once with its id" }),
        ),
      },
      { open: true },
    ),
    execute: async (
      args: BashToolInput & { background?: boolean | undefined },
      api: ToolExecutionApi,
      context: Context,
    ) => {
      if (args.background !== true)
        return bash.execute(
          { ...args, timeout: args.timeout ?? LIMIT_SECONDS },
          api,
          context,
        );
      const cwd = api.env?.cwd;
      if (cwd === undefined) return refusal("There is no folder to run it in.");
      if (args.timeout !== undefined && !(args.timeout > 0))
        return refusal("The timeout is a number of seconds.");
      return inBackground(
        task,
        {
          command: args.command,
          cwd,
          ...(args.timeout === undefined
            ? {}
            : { timeoutMs: args.timeout * 1000 }),
        },
        api,
        context,
      );
    },
  } as unknown as ToolRegistration;

  const manage = defineTool({
    name: COMMANDS_TOOL,
    description: withCard(
      'The commands you started with `background`. "list": each with its state. "read": what one printed since you last read it, or its last `lines` lines. "stop": end one and all it started.',
      COMMANDS_CARD,
    ),
    parameters: obj({
      action: oneOf(["list", "read", "stop"]),
      id: opt(num({ description: "read, stop: the command's id." })),
      lines: opt(num({ description: "read: how many of the last lines." })),
    }),
    outputLimits: { retain: "tail" },
    async execute(args, api) {
      const own = commands.of(Number(api.conversationId));
      if (args.action === "list")
        return text(own.map(line).join("\n") || "No background commands.");
      const record = own.find((item) => item.id === args.id);
      if (record === undefined)
        return refusal(
          "No such command in this conversation. Use list for the ids.",
        );
      if (args.action === "stop") {
        await commands.stop(record.id);
        return text(line(record));
      }
      const lines =
        args.lines === undefined
          ? undefined
          : Math.max(1, Math.floor(args.lines));
      const { text: output, skipped } = await commands.read(record.id, lines);
      return text(
        [
          line(record),
          ...(skipped ? ["(earlier output left out)"] : []),
          output.trim() === ""
            ? lines === undefined
              ? "Nothing new."
              : "It printed nothing."
            : output,
          whyBoxed(
            record.cwd,
            record.command,
            output,
            record.startedAt,
            record.conversationId,
          ) ??
            whyReadOnly(output) ??
            "",
        ]
          .join("\n")
          .trimEnd(),
      );
    },
  });
  const registrations = [shell, manage as ToolRegistration];
  return {
    id: "commands",
    name: "Commands",
    description: "Run shell commands in the project's folder.",
    kind: "builtin",
    needsFolder: true,
    tools: [
      {
        name: shell.name,
        label: "Shell",
        description: "Run a command and read its output.",
        enabledByDefault: true,
        card: BASH_CARD,
      },
      {
        name: COMMANDS_TOOL,
        label: "Background commands",
        description: "Read and stop commands that run on in the background.",
        enabledByDefault: true,
        card: COMMANDS_CARD,
      },
    ],
    changes: { [shell.name]: "folder" },
    inOrder: [shell.name],
    extension: {
      name: "workstation-commands",
      tools: registrations,
      tasks: [task],
    },
    registrations,
  };
}
