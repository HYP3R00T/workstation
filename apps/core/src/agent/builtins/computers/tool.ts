// `run_there`: runs one command on another computer that the owner added in Preferences, Tools. A project they
// set to use it needs no more; anywhere else a card shows what is sent, where and what runs, each time.
import { messageOf } from "../../../base/shared/errors.ts";
import { given } from "../../../base/shared/given.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { createBashTool } from "../../../models/engine/durable-tools.ts";
import {
  arr,
  bool,
  num,
  obj,
  opt,
  str,
} from "../../../models/engine/schema.ts";
import {
  IN_ORDER,
  type ToolGroupEntry,
} from "../../../models/engine/tool-group.ts";
import { sandboxOf } from "../../../safety/fence/sandbox.ts";
import { type CommandTask, inBackground } from "../../tools/command/task.ts";
import { LIMIT_SECONDS } from "../../tools/command/tool.ts";
import { askPerson, projectHere, WAITING } from "../agree.ts";
import { admin } from "../lent.ts";

const refusal = (why: string) => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

const computers = () => admin.ops?.host.env.computers;

/** Inside the folder, and never git's own. */
const mayBring = (path: string): boolean =>
  /^[^/~-]/.test(path) &&
  !path.split("/").some((part) => part === ".." || part === ".git");

function thereTool(task: CommandTask): ToolRegistration {
  const bash = createBashTool();
  return defineTool({
    name: "run_there",
    ...IN_ORDER,
    deferred: true,
    description: `Run a heavy command on another computer of the person's, such as a server. It sends your folder there first (not what .gitignore names, .git, or .env files), runs the command in that copy, and brings back only the paths in \`bring\`. What it leaves there stays for the next time. Saved secrets are not there. It is stopped after ${LIMIT_SECONDS} seconds unless \`timeout\` says otherwise; use \`background\` for anything longer.`,
    parameters: obj({
      computer: str({ description: "Its name. A wrong one lists them." }),
      command: str({ description: "Bash command", minLength: 1 }),
      bring: opt(
        arr(str(), {
          description: "Files or folders to bring back, such as dist.",
        }),
      ),
      timeout: opt(num({ description: "Timeout in seconds" })),
      background: opt(bool({ description: "As for bash" })),
    }),
    ...given({ outputLimits: bash.outputLimits }),
    execute: async (
      { computer: name, command, bring = [], timeout, background },
      api: ToolExecutionApi,
      context: Context,
    ) => {
      const cwd = api.env?.cwd;
      const known = computers();
      if (cwd === undefined || known === undefined)
        return refusal("There is no folder to work in.");
      const there = known.on.find(
        (item) => item.name.toLowerCase() === name.trim().toLowerCase(),
      );
      if (there === undefined)
        return refusal(
          `There is no ${name}. There is: ${known.on.map((item) => item.name).join(", ")}.`,
        );
      if (sandboxOf(cwd)?.sites !== undefined)
        return refusal(
          "The network of this project is off or limited, and another computer has a network of its own. Run it here, or ask the person.",
        );
      const wrong = bring.find((path) => !mayBring(path));
      if (wrong !== undefined)
        return refusal(`${wrong} is not a path inside your folder.`);
      if (timeout !== undefined && !(timeout > 0))
        return refusal("The timeout is a number of seconds.");
      try {
        const line = await known.lineFor(there, command, bring);
        if (projectHere(Number(api.conversationId))?.computer !== there.id) {
          const said = await askPerson(
            {
              title: `Run this on ${there.name}?`,
              message: [
                `\`\`\`\`bash\n${command}\n\`\`\`\``,
                `Copies ${cwd} to ${there.to}. It runs as you there, outside Workstation's fence.`,
                ...(bring.length === 0
                  ? []
                  : [`Brings back ${bring.join(", ")}.`]),
              ].join("\n\n"),
              kind: "confirm",
              cardOnly: true,
            },
            "the project's settings, Other computer",
            api,
            context,
          );
          if (said.kind === "wait") return WAITING;
          if (said.kind === "no") return refusal(said.why);
        }
        if (background === true)
          return inBackground(
            task,
            {
              command: `On ${there.name}: ${command}`,
              run: line,
              cwd,
              ...given({
                timeoutMs: timeout === undefined ? undefined : timeout * 1000,
              }),
            },
            api,
            context,
          );
        return bash.execute(
          { command: line, timeout: timeout ?? LIMIT_SECONDS },
          api,
          context,
        );
      } catch (error) {
        return refusal(messageOf(error));
      }
    },
  }) as unknown as ToolRegistration;
}

export function computersGroup({
  command,
}: {
  command: CommandTask;
}): ToolGroupEntry {
  const tool = thereTool(command);
  return {
    id: "computers",
    name: "Other computers",
    description: "Run heavy commands on another computer of yours.",
    kind: "builtin",
    needsFolder: true,
    blockedBy: () =>
      (computers()?.on.length ?? 0) > 0
        ? undefined
        : "Needs a computer, added and switched on in Preferences, Tools",
    tools: [
      {
        name: tool.name,
        label: "Run elsewhere",
        description: "Run a command on another computer, with your files.",
        enabledByDefault: true,
        card: {
          use: "Long compiles, big test runs and renders.",
          avoid: "Anything quick: sending the files takes longer.",
          with: ["bash", "commands", "wait"],
        },
      },
    ],
    changes: { [tool.name]: "folder" },
    extension: defineExtension({
      name: "workstation-computers",
      tools: [tool],
    }),
    registrations: [tool],
  };
}
