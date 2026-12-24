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
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { admin } from "../admin/ops.ts";
import { askPerson, projectHere, WAITING } from "../agree.ts";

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
    `${hook.key}  ${hook.replacedBy !== undefined ? `on, but ${hook.replacedBy} runs in its place here` : hook.state === "changed" ? "off: its file changed since the person agreed to it" : hook.state}  ${hook.when ?? ""}  ${hook.path}`,
    ...(hook.description === "" ? [] : [`  ${hook.description}`]),
    ...(hook.problem === undefined ? [] : [`  Problem: ${hook.problem}`]),
    ...(last === undefined
      ? []
      : [
          `  Last run ${new Date(last.at).toISOString()}: ${last.effect}${last.text === undefined ? "" : `, ${last.text}`}`,
        ]),
  ].join("\n");
};

const questionFor = (
  hook: HookInfo,
  on: boolean,
  place: string,
): AskQuestion => ({
  title: `Switch ${on ? "on" : "off"} the hook ${hook.name}${place}?`,
  message: `${hook.when ?? "It has a problem"}${hook.project === undefined ? "" : `, in ${hook.project}`}\n\n${hook.text.trim()}`,
  kind: "confirm",
  revision: hook.hash,
  link: { path: hook.path },
});

/** Switches a hook once the person agreed to its file as the card showed it. */
export async function switchHook(
  key: string,
  on: boolean,
  where: "conversation" | "project" | "everywhere",
  api: ToolExecutionApi,
  context: Context,
) {
  const hooks = admin.ops?.host.hooks;
  if (hooks === undefined) return refusal("Hooks are not running.");
  const id = Number(api.conversationId);
  const hook = await hooks.look(key, id);
  if (hook.problem !== undefined && on) return refusal(hook.problem);
  const project = projectHere(id);
  if (where === "project" && project === undefined)
    return refusal("This conversation is in no project.");
  if (
    where === "conversation" &&
    (on ? hook.state === "on" : hook.state === "off")
  )
    return text(`It is ${on ? "on" : "off"} already.`);
  const said = await askPerson(
    questionFor(
      hook,
      on,
      where === "conversation"
        ? " in this conversation"
        : where === "project"
          ? ` in the project ${project?.name}`
          : hook.key.startsWith("project:")
            ? ""
            : " everywhere",
    ),
    "Preferences, Hooks",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  await hooks.switch(
    hook.key,
    on,
    said.question.revision ?? "",
    where === "conversation"
      ? { conversation: id }
      : where === "project" && project !== undefined
        ? { project: project.id }
        : {},
    id,
  );
  return text(show(await hooks.look(hook.key, id)));
}

const hooksTool = defineTool({
  name: NAME,
  deferred: true,
  description:
    'Hooks are small files that act at a set moment, such as before a tool runs: they always happen, where a note may be forgotten. Read `hooks.md` of the skill `workstation` before you write one. "list": every hook here, its state and last run. "create": write one, off. "test": run one on `input`, or on the latest thing it would have seen; nothing it says is done. "on" and "off" ask the person, who sees the file; `where` says for which place, everywhere without it.',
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
    where: opt(oneOf(["conversation", "project", "everywhere"])),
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
      return await switchHook(
        hook.key,
        args.action === "on",
        args.where ?? "everywhere",
        api,
        context,
      );
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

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
          with: ["workstation"],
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
