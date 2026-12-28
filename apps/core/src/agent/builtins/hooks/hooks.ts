// Hooks, as `make` handles them: an agent writes a hook, tests it, and asks the person to switch it on or off. Their yes is to the
// file as the question shows it, so a file that changed while they read is not switched. The design is docs/designs/hooks.md.
import type { AskQuestion, HookInfo } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import type {
  ToolExecutionApi,
  ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { admin } from "../admin/ops.ts";
import { askPerson, projectHere, WAITING } from "../agree.ts";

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

/** What `make` does with a hook. */
export async function makeHook(
  args: {
    action: string;
    name: string;
    text?: string | undefined;
    level?: string | undefined;
    where?: "conversation" | "project" | "everywhere" | undefined;
    input?: string | undefined;
  },
  api: ToolExecutionApi,
  context: Context,
): Promise<Awaited<ReturnType<typeof switchHook>>> {
  const hooks = admin.ops?.host.hooks;
  if (hooks === undefined) return refusal("Hooks are not running.");
  const id = Number(api.conversationId);
  if (args.action === "list") {
    const found = await hooks.near(id);
    return text(found.map(show).join("\n") || "No hooks here yet.");
  }
  if (args.action === "create") {
    if (args.level === "studio")
      return refusal("A studio's hook is a file in the studio's folder.");
    const made = await hooks.create(
      id,
      args.name,
      args.text ?? "",
      args.level === "project",
    );
    return text(
      `Written, and off.\n${show(made)}\nTest it, then ask for it to be switched on.`,
    );
  }
  const hook = await hooks.look(args.name, id);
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
  if (args.action !== "on" && args.action !== "off")
    return refusal(
      "A hook has list, create, test, on and off. To change one that is off, create it again.",
    );
  return await switchHook(
    hook.key,
    args.action === "on",
    args.where ?? "everywhere",
    api,
    context,
  );
}
