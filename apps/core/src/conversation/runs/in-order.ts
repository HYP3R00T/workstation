// The steps of one answer run side by side, but for those that would get in each other's way: one that changes something
// waits for those before it that change or read a file, and a file is read only after the steps before that write it. A
// long command so holds up what would change things too, and neither a file that is read nor an agent that is started.
import { homedir } from "node:os";
import { resolve } from "node:path";
import { READ_TOOL } from "../../agent/skills/skills.ts";
import type { ToolCatalog } from "../../agent/tools/catalog.ts";
import type { ToolCall } from "../../models/engine/ai.ts";
import {
  defineExtension,
  type HookApi,
  hook,
  LiveDoc,
  type TaskId,
  ToolTask,
} from "../../models/engine/durable.ts";
import type { HostParts } from "../host/parts.ts";

type Call = Pick<ToolCall, "id" | "name" | "arguments">;

/** The calls of its answer that a call waits for. `calls` are all of them, in the order the model wrote them. */
export function waitsFor(
  calls: readonly Call[],
  id: string,
  cwd: string,
  tools: Pick<ToolCatalog, "changes" | "takesTurn">,
): string[] {
  const at = calls.findIndex((call) => call.id === id);
  const call = calls[at];
  if (call === undefined) return [];
  const before = calls.slice(0, at);
  const fileOf = ({ arguments: { path } }: Call) =>
    typeof path === "string"
      ? resolve(cwd, path.replace(/^~(?=\/|$)/, homedir()))
      : undefined;
  const waits = tools.takesTurn(call.name)
    ? ({ name }: Call) => tools.takesTurn(name) || name === READ_TOOL
    : call.name === READ_TOOL
      ? (other: Call) =>
          tools.changes(other.name) === "path" && fileOf(other) === fileOf(call)
      : () => false;
  return before.filter(waits).map((other) => other.id);
}

/** All calls of the answer this one is in. */
async function callsWith(
  id: string,
  api: HookApi,
  context: Parameters<HookApi["entries"]>[3],
): Promise<Call[]> {
  const { items } = await api.entries(
    { order: "descending" },
    50,
    undefined,
    context,
  );
  for (const { model } of items)
    for (const message of model ?? []) {
      if (message.role !== "assistant") continue;
      const calls = message.content.filter((part) => part.type === "toolCall");
      if (calls.some((call) => call.id === id)) return calls;
    }
  return [];
}

/** Installed first: the hooks after it see things as the steps before left them. */
export const turnPoints = (host: () => HostParts | undefined) =>
  defineExtension({
    name: "workstation-in-order",
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, api, context) => {
          const env = host()?.env;
          // What a script calls, it waits for itself.
          if (env === undefined || call.parent !== undefined) return undefined;
          if (!env.tools.takesTurn(call.name) && call.name !== READ_TOOL)
            return undefined;
          const live = await api.snapshot(LiveDoc, api.conversationId, context);
          const slots = live?.tools ?? [];
          if (slots.length < 2) return undefined;
          const { cwd = "/" } = await api.agent(context);
          const before = new Set(
            waitsFor(
              await callsWith(call.id, api, context),
              call.id,
              cwd,
              env.tools,
            ),
          );
          const tasks = slots.flatMap(({ callId, taskId }): TaskId[] =>
            before.has(callId) && taskId !== undefined ? [taskId] : [],
          );
          await Promise.all(
            tasks.map((task) => env.harness.waitForTask(task, context)),
          );
          return undefined;
        },
      }),
    ],
  });
