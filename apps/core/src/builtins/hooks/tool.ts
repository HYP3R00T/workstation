// The `hooks` tool: an agent writes a hook, tests it, and asks the person to switch it on or off. Their yes is to the
// file as the question shows it, so a file that changed while they read is not switched. The design is docs/designs/hooks.md.
import type { AskQuestion, HookInfo } from "@workstation/protocol";
import type { Context } from "../../engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { ASK_TOOL, AskSignal, HOOK_SIGNAL } from "../../tools/ask.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { admin } from "../admin/ops.ts";

const NAME = "hooks";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

const show = (hook: HookInfo): string => {
  const [last] = hook.runs;
  return [
    `${hook.key}  ${hook.state === "changed" ? "off: its file changed since the person agreed to it" : hook.state}  ${hook.when ?? ""}  ${hook.path}`,
    ...(hook.description === "" ? [] : [`  ${hook.description}`]),
    ...(hook.problem === undefined ? [] : [`  Problem: ${hook.problem}`]),
    ...(last === undefined
      ? []
      : [
          `  Last run ${new Date(last.at).toISOString()}: ${last.effect}${last.text === undefined ? "" : `, ${last.text}`}`,
        ]),
  ].join("\n");
};

const questionFor = (hook: HookInfo, on: boolean): AskQuestion => ({
  title: `Switch ${on ? "on" : "off"} the hook ${hook.name}?`,
  message: `${hook.when ?? "It has a problem"}${hook.project === undefined ? "" : `, in ${hook.project}`}\n\n${hook.text.trim()}`,
  kind: "confirm",
  revision: hook.hash,
  link: { path: hook.path },
});

const hooksTool = defineTool({
  name: NAME,
  deferred: true,
  description:
    'Hooks are small files that act at a set moment, such as before a tool runs: they always happen, where a note may be forgotten. Read the skill `hooks` before you write one. "list": every hook here, its state and last run. "create": write one, off. "test": run one on `input`, or on the latest thing it would have seen; nothing it says is done. "on" and "off" ask the person, who sees the file.',
  parameters: obj({
    action: oneOf(["list", "create", "test", "on", "off"]),
    key: opt(str({ description: "test, on, off: its key from list." })),
    name: opt(str({ description: "create: lowercase letters, digits and -." })),
    text: opt(str({ description: "create: the whole file." })),
    project: opt(
      bool({
        description:
          "create: true to keep it with this project, in .agents/hooks. Otherwise it is the person's, for every conversation.",
      }),
    ),
    input: opt(
      str({
        description:
          "test: the message or answer to run it on, or for a tool moment JSON with tool, arguments and result.",
      }),
    ),
  }),
  replay: "unsafe",
  execute: async (args, api, context) => {
    const hooks = admin.ops?.host.hooks;
    if (hooks === undefined) return refusal("Hooks are not running.");
    const id = Number(api.conversationId);
    try {
      if (args.action === "list") {
        const found = await hooks.near(id);
        return text(found.map(show).join("\n") || "No hooks here yet.");
      }
      if (args.action === "create") {
        const made = await hooks.create(
          id,
          args.name?.trim() ?? "",
          args.text ?? "",
          args.project === true,
        );
        return text(
          `Written, and off.\n${show(made)}\nTest it, then ask for it to be switched on.`,
        );
      }
      const hook = await hooks.look(args.key?.trim() ?? "", id);
      if (args.action === "test") {
        const { tools } = await api.agent(context);
        // Testing a command runs it, so it takes a yes or a shell of the agent's own.
        if (
          hook.state !== "on" &&
          hook.runsCommand &&
          !tools.some((tool) => tool.name === "bash")
        )
          return refusal(
            "Its command can be tested once it is on: you have no shell to run it with.",
          );
        const run = await hooks.test(hook.key, id, args.input);
        return text(
          `${run.effect}${run.text === undefined ? "" : `: ${run.text}`} (${run.ms} ms)`,
        );
      }
      const on = args.action === "on";
      if (hook.problem !== undefined && on) return refusal(hook.problem);
      if (on ? hook.state === "on" : hook.state === "off")
        return text(`It is ${args.action} already.`);
      const agreed = await agreement(hook, on, api, context);
      if (agreed === "wait")
        return { kind: "sleep", signals: [AskSignal.key(HOOK_SIGNAL)] };
      if ("why" in agreed) return refusal(agreed.why);
      await hooks.switch(hook.key, on, agreed.hash, id);
      return text(show(await hooks.look(hook.key, id)));
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

/** The person's yes to the file with this hash, "wait" while their answer is out, or why not. */
async function agreement(
  hook: HookInfo,
  on: boolean,
  api: ToolExecutionApi,
  context: Context,
): Promise<"wait" | { hash: string } | { why: string }> {
  const hooks = admin.ops?.host.hooks;
  const id = Number(api.conversationId);
  const { tools } = await api.agent(context);
  if (
    hooks === undefined ||
    hooks.isHelper(id) ||
    !tools.some((tool) => tool.name === ASK_TOOL)
  )
    return {
      why: "This needs the person's yes, and you cannot ask them. Say so in your answer; they can switch it in Preferences, Hooks.",
    };
  // Kept with the call, so what the person agreed to is known also after a restart.
  const shown = await api.memo<{ hash: string }>(
    "workstation.hook-shown",
    { hash: hook.hash },
    context,
  );
  const state = await api.readSignal(AskSignal, HOOK_SIGNAL, context);
  if (state === undefined) {
    hooks.asks(id, api.callId, questionFor(hook, on));
    return "wait";
  }
  return state.kind === "value" &&
    state.value.outcome === "answered" &&
    state.value.value === true
    ? shown
    : {
        why: "The person did not agree. Do not ask again unless they tell you to.",
      };
}

/** Hooks, on by default: an agent asked for something that must always happen can propose one. */
export function hooksGroup(): ToolGroupEntry {
  return {
    id: "hooks",
    name: "Hooks",
    description: "Write, test and switch hooks, which act at a set moment.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: NAME,
        label: "Hooks",
        description:
          "Write and test hooks. Switching one on or off asks you first.",
        enabledByDefault: true,
        card: {
          use: "Something must happen every time, or must never happen.",
          avoid: "A preference that leaves room to judge: a note or a skill.",
          with: ["hooks"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-hooks-tool",
      tools: [hooksTool],
    }),
    registrations: [hooksTool],
  };
}
