// `wait`: the agent sleeps until something happens, and no model runs meanwhile. The call parks in Durable, so it goes on
// waiting after Core restarts. Whatever it waits for, a message to the conversation ends it: nobody talks to a sleeper.
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { AbilityCard } from "@workstation/protocol";
import type { JsonValue } from "../../../models/engine/chord-json.ts";
import {
  defineExtension,
  defineSignal,
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { num, obj, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { withCard } from "../card.ts";
import type { Commands } from "../command/process.ts";
import { outcomeOf } from "../command/task.ts";
import { changedSince, lookOf, type Waits } from "./waits.ts";

export const WAIT_SIGNAL = "workstation.wake";

export const WakeUp = defineSignal({
  name: WAIT_SIGNAL,
  version: 1,
  schema: obj({}),
});

/** What the call keeps while it sleeps. */
type Slept = { round: number; since: number; until?: number; look?: string };

const Parameters = obj({
  command: opt(num({ description: "Until this background command ends." })),
  path: opt(
    str({
      description: "Until this file, or anything in this folder, changes.",
    }),
  ),
  seconds: opt(num({ description: "At most this long." })),
  until: opt(
    str({ description: 'At most until this local time: "YYYY-MM-DD HH:MM".' }),
  ),
});

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

/** The longest a timer runs in JavaScript; a wait is never that long either. */
const MOST_MS = 24 * 24 * 60 * 60 * 1000;

const CARD: AbilityCard = {
  use: "The next step depends on something that ends or changes within about an hour.",
  avoid:
    "Anything later than that, or repeated: schedule, which sends you a message when it is time, so that you can end your turn now.",
  with: ["commands", "schedule"],
};

export function waitGroup(waits: Waits, commands: Commands): ToolGroupEntry {
  const wait = defineTool<typeof Parameters, JsonValue, Slept>({
    name: "wait",
    description: withCard(
      "Sleep until something happens, at no cost: a background command ends, a file or folder changes, or a time comes. The first one ends it, and so does a message to you. It goes on over a restart. Use it instead of `sleep` or checking again and again. You get back what ended it.",
      CARD,
    ),
    parameters: Parameters,
    replay: "safe",
    async execute(args, api) {
      const id = Number(api.conversationId);
      const slept = api.checkpoint;
      let path: string | undefined;
      if (args.path !== undefined) {
        const given = args.path.replace(/^~(?=\/|$)/, homedir());
        if (!isAbsolute(given) && api.env === undefined)
          return refusal("Give the whole path: there is no folder here.");
        path = resolve(
          join(isAbsolute(given) ? "" : (api.env?.cwd ?? ""), given),
        );
      }
      const command =
        args.command === undefined ? undefined : commands.get(args.command);
      if (args.command !== undefined && command?.conversationId !== id)
        return refusal(
          "No such command in this conversation. `commands` lists them.",
        );
      let state = slept;
      if (state === undefined) {
        const now = api.now();
        const times = [
          ...(args.seconds === undefined ? [] : [now + args.seconds * 1000]),
          ...(args.until === undefined
            ? []
            : [new Date(args.until.trim().replace(" ", "T")).getTime()]),
        ];
        if (times.some((time) => !(time > now && time - now <= MOST_MS)))
          return refusal(
            "The time is in the future, at most 24 days from now. A later one is a schedule.",
          );
        state = {
          round: 0,
          since: now,
          ...(times.length === 0 ? {} : { until: Math.min(...times) }),
          ...(path === undefined ? {} : { look: await lookOf(path) }),
        };
      }
      const { since, until, look } = state;
      const changed = async () =>
        path !== undefined && (await lookOf(path)) !== look;
      const happened = async () => {
        if (command?.endedAt !== undefined)
          return `Command ${command.id} ${outcomeOf(command)}.`;
        if (path !== undefined && (await changed())) {
          const files = await changedSince(path, since);
          return files.length === 0
            ? `${path} changed.`
            : `${path} changed:\n${files.slice(0, 20).join("\n")}${files.length > 20 ? `\nand ${files.length - 20} more` : ""}`;
        }
        if (until !== undefined && api.now() >= until) return "The time came.";
        const message = await waits.message(id);
        if (message === "next")
          return "A message arrived. You see it next: read it before you go on.";
        if (message === "after")
          return "A message arrived. You see it once your turn ends, so end it now and say in a line what is still open. Until then, every wait ends at once.";
        return undefined;
      };
      const what = await happened();
      if (what !== undefined) {
        waits.disarm(Number(api.taskId));
        return text(what);
      }
      const round = state.round + 1;
      const key = `wake-${round}`;
      try {
        await waits.arm(
          Number(api.taskId),
          { conversationId: id, key, command: args.command, path },
          async () => (await happened()) !== undefined,
        );
      } catch (error) {
        return refusal(error instanceof Error ? error.message : String(error));
      }
      return {
        kind: "sleep",
        checkpoint: { ...state, round },
        signals: [WakeUp.key(key)],
        ...(until === undefined ? {} : { until }),
      };
    },
    async cancel(_args, api) {
      waits.disarm(Number(api.taskId));
    },
  });
  return {
    id: "wait",
    name: "Waiting",
    description: "Sleep until something happens, without using a model.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: wait.name,
        label: "Wait",
        description:
          "Sleep until a command ends, a file changes, a time comes or a message arrives.",
        enabledByDefault: true,
        card: CARD,
      },
    ],
    extension: defineExtension({ name: "workstation-wait", tools: [wait] }),
    registrations: [wait],
  };
}
