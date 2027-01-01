// Where the owner's hooks meet Durable's: one extension that runs them before and after a tool, when a helper starts,
// when a turn ends, and before a summary. The moments Core has itself (a message sent, a helper's report, a conversation
// put away) are run where they happen.
import type { AskQuestion, Provenance } from "@workstation/protocol";
import { AskSignal, HOOK_SIGNAL } from "../../agent/tools/ask.ts";
import { envelope } from "../../base/provenance/envelope.ts";
import { shownAlone } from "../../base/shared/command-about.ts";
import type { ClaudeCode } from "../../models/claude-code/claude-code.ts";
import type { LookedAt } from "../../models/claude-code/session/guard.ts";
import { arrived } from "../../models/claude-code/session/results.ts";
import type { AssistantMessage } from "../../models/engine/ai.ts";
import type { Context } from "../../models/engine/chord-context.ts";
import type { JsonValue } from "../../models/engine/chord-json.ts";
import {
  CompactionTask,
  defineExtension,
  GenerationTask,
  type HookApi,
  hook,
  type ToolExecutionResult,
  type ToolHookCall,
  type ToolHooks,
  ToolTask,
} from "../../models/engine/durable.ts";
import type { OwnerHooks } from "./owner-hooks.ts";

/** A hook's words reach a model as Core's own: the owner agreed to the hook. */
const FROM_HOOK: Provenance = {
  source: { kind: "system", id: "hook" },
  trust: "system",
  wake: "notice",
};
export const hookNotice = (text: string): string => envelope(FROM_HOOK, text);
const NOTICE_START = hookNotice("").split("\n")[0] ?? "";

/** How often the hooks may send the agent back before its answer stands. */
const MOST_SENT_BACK = 3;
const MEMO = "workstation.hooks";
/** Durable's codes for a call that never ran to its end. */
export const NOT_RUN = new Set(["blocked", "aborted", "abandoned"]);

/** What the hooks said about a call, kept with it so that waking it up does not run them again. */
type Decided = {
  stop?: string;
  ask?: string;
  arguments?: Record<string, JsonValue>;
  add?: string;
};

export const helperCannotAsk = (why: string): string =>
  `${why}\nThis needs the person's yes, and a helper cannot ask them: say so in your report.`;

export function hookPoints(
  hooksNow: () => OwnerHooks | undefined,
  claude?: Pick<ClaudeCode, "lookedAt">,
) {
  return defineExtension({
    name: "workstation-hooks",
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, api, context) => {
          const hooks = hooksNow();
          return hooks && mayRun(hooks, call, api, context);
        },
        afterTool: async (call, result, api, context) => {
          const hooks = hooksNow();
          return (
            hooks &&
            lookedAt(hooks, call, result, api, context, () =>
              claude?.lookedAt(call.id),
            )
          );
        },
      }),
      hook(GenerationTask, {
        onYield: async (answer, api, context) => {
          const hooks = hooksNow();
          return hooks && goesOn(hooks, answer, api, context);
        },
      }),
      hook(CompactionTask, {
        beforeCompact: async ({ reason }, api, context) => {
          const hooks = hooksNow();
          return hooks && holdsUp(hooks, reason, api, context);
        },
      }),
    ],
  });
}

/** Whether a call may run, as the hooks say, and with which arguments. What they ask, the owner answers on a card. */
async function mayRun(
  hooks: OwnerHooks,
  call: ToolHookCall,
  api: HookApi,
  context: Context,
): Promise<Awaited<ReturnType<ToolHooks["beforeTool"]>>> {
  const id = Number(api.conversationId);
  let decided = await api.memo<Decided>(MEMO, context);
  if (decided === undefined) {
    const said = await beforeCall(hooks, id, call, api, context);
    if (said === undefined) return undefined;
    decided = await api.memo<Decided>(MEMO, said, context);
  }
  if (decided.stop !== undefined) return { block: decided.stop };
  const changed =
    decided.arguments === undefined
      ? undefined
      : { arguments: decided.arguments };
  const { ask } = decided;
  if (ask === undefined) return changed;
  if (hooks.isHelper(id))
    return {
      block: helperCannotAsk(ask),
    };
  const state = await api.readSignal(AskSignal, HOOK_SIGNAL, context);
  if (state === undefined) {
    hooks.asks(id, call.id, question(call.name, ask));
    return { sleep: { signals: [AskSignal.key(HOOK_SIGNAL)] } };
  }
  if (
    state.kind === "value" &&
    state.value.outcome === "answered" &&
    state.value.value === true
  )
    return changed;
  const note =
    state.kind === "value" && state.value.note !== undefined
      ? ` Their note: ${state.value.note}`
      : "";
  return {
    block: `${ask}\n${state.kind === "value" && state.value.outcome === "discuss" ? "The person wrote in the chat instead of answering: end your turn and read it." : `The person said no: do not do this another way.${note}`}`,
  };
}

/** The result of a call, with what the hooks add to it or put in its place. */
async function lookedAt(
  hooks: OwnerHooks,
  call: ToolHookCall,
  result: ToolExecutionResult,
  api: HookApi,
  context: Context,
  /** What they made of it already, where Claude Code took the step and waited for them. */
  known: () => LookedAt | null | undefined,
): Promise<ToolExecutionResult | undefined> {
  // A call that was held back or cut off has nothing to look at.
  if (result.diagnostics?.some(({ code }) => NOT_RUN.has(code ?? "")))
    return undefined;
  const before = await api.memo<Decided>(MEMO, context);
  const id = Number(api.conversationId);
  const text = (result.output ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
  const earlier = known();
  const said =
    earlier === undefined
      ? madeOf(
          await hooks.run(
            "after-tool",
            id,
            {
              tool: call.name,
              arguments: shownAlone(call.name, call.arguments),
              result: text,
              failed: result.isError === true,
            },
            await at(api, context),
          ),
        )
      : earlier;
  // What Claude Code put in its place already stays as the model got it.
  const now =
    earlier?.now !== undefined && arrived(text, earlier.now)
      ? undefined
      : said?.now;
  if (earlier && now !== undefined) hooks.onlyBeside(earlier.by, id);
  const add = [before?.add, ...(said?.add ?? [])].filter(
    (text) => text !== undefined,
  );
  if (add.length === 0 && now === undefined && said?.stopped !== true)
    return undefined;
  return {
    ...result,
    ...(said?.stopped === true ? { isError: true } : {}),
    output: [
      ...(now !== undefined
        ? [{ type: "text" as const, text: now }]
        : (result.output ?? [])),
      ...add.map((text) => ({
        type: "text" as const,
        text: `\n${text}`,
      })),
    ],
  };
}

/** What they want with a result, in one form. */
export function madeOf(
  said: Awaited<ReturnType<OwnerHooks["run"]>>,
): LookedAt | undefined {
  const now = said?.stop ?? said?.change;
  return (
    said && {
      ...{ add: said.add, by: said.by },
      ...(typeof now === "string" ? { now } : {}),
      ...(said.stop === undefined ? {} : { stopped: true }),
    }
  );
}

/** Sends the agent back to work when the hooks have something to say to its answer. */
async function goesOn(
  hooks: OwnerHooks,
  answer: AssistantMessage,
  api: HookApi,
  context: Context,
): Promise<{ kind: "continue"; continue: string } | undefined> {
  const id = Number(api.conversationId);
  if (hooks.isHelper(id)) return undefined;
  if (answer.stopReason === "error" || answer.stopReason === "aborted")
    return undefined;
  const said = await hooks.run(
    "turn-end",
    id,
    {
      text: answer.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join(""),
    },
    await at(api, context),
  );
  if (said === undefined || said.add.length === 0) return undefined;
  if ((await sentBack(api, context)) >= MOST_SENT_BACK) return undefined;
  return {
    kind: "continue",
    continue: hookNotice(said.add.join("\n\n")),
  };
}

/** Whether the hooks hold up a summary. */
async function holdsUp(
  hooks: OwnerHooks,
  reason: string,
  api: HookApi,
  context: Context,
): Promise<{ kind: "decline" } | undefined> {
  // Without this summary the next request would not fit: no hook can hold it up.
  if (reason === "overflow") return undefined;
  const said = await hooks.run(
    "before-summary",
    Number(api.conversationId),
    { text: reason },
    await at(api, context),
  );
  return said?.stop === undefined ? undefined : { kind: "decline" };
}

async function at(api: HookApi, context: Context) {
  const { cwd } = await api.agent(context);
  return { ...(cwd === undefined ? {} : { cwd }), signal: context.abortSignal };
}

/** Runs the hooks for a call, and for the helper it starts when it is one that does. */
async function beforeCall(
  hooks: OwnerHooks,
  id: number,
  call: { name: string; arguments: Record<string, unknown> },
  api: HookApi,
  context: Context,
): Promise<Decided | undefined> {
  const where = await at(api, context);
  const tool = await hooks.run(
    "before-tool",
    id,
    { tool: call.name, arguments: shownAlone(call.name, call.arguments) },
    where,
  );
  let args = (tool?.change as Record<string, unknown> | undefined) ?? undefined;
  const now = args ?? call.arguments;
  const { task } = now;
  const starts =
    call.name === "agent" &&
    (now.action === undefined || now.action === "start") &&
    typeof task === "string";
  const helper =
    starts && tool?.stop === undefined
      ? await hooks.run("helper-start", id, { text: task }, where)
      : undefined;
  if (typeof helper?.change === "string" || (helper?.add.length ?? 0) > 0)
    args = {
      ...now,
      task: [helper?.change ?? task, ...(helper?.add ?? [])].join("\n\n"),
    };
  if (tool === undefined && helper === undefined) return undefined;
  const stop = tool?.stop ?? helper?.stop;
  const ask = [tool?.ask, helper?.ask].filter((text) => text !== undefined);
  return {
    ...(stop === undefined ? {} : { stop }),
    ...(ask.length === 0 ? {} : { ask: ask.join("\n") }),
    ...(args === undefined
      ? {}
      : { arguments: args as Record<string, JsonValue> }),
    ...(tool === undefined || tool.add.length === 0
      ? {}
      : { add: tool.add.join("\n\n") }),
  };
}

const question = (tool: string, why: string): AskQuestion => ({
  title: `Let the agent use ${tool}?`,
  message: why,
  kind: "confirm",
});

/** How many times in a row the hooks already sent the agent back, since anyone else wrote. */
async function sentBack(api: HookApi, context: Context): Promise<number> {
  const page = await api.entries(
    { order: "descending" },
    200,
    undefined,
    context,
  );
  let count = 0;
  for (const entry of page.items) {
    const message = entry.model?.[0];
    if (message?.role !== "user") continue;
    const { content } = message;
    const text =
      typeof content === "string"
        ? content
        : content
            .map((part) => (part.type === "text" ? part.text : ""))
            .join("");
    if (!text.startsWith(NOTICE_START)) break;
    count++;
  }
  return count;
}
