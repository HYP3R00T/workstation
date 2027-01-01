// Where Claude Code's steps meet Durable's. Each one is a tool call here, under the name Workstation has for it, so
// switches, hooks, questions and records work on it as on any; running it lets Claude Code take the step itself.

import type { Context } from "../../engine/chord-context.ts";
import type { JsonValue } from "../../engine/chord-json.ts";
import {
  defineExtension,
  defineTool,
  type Extension,
  GenerationTask,
  hook,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
  ToolTask,
  wrapTool,
} from "../../engine/durable.ts";
import { obj, str } from "../../engine/schema.ts";
import type { ToolGroupEntry } from "../../engine/tool-group.ts";
import type { TakesSteps } from "../../programs/program.ts";
import type { ClaudeCode } from "../claude-code.ts";
import { CLAUDE_CODE } from "../models.ts";
import { DONE_THERE, OTHER_STEP } from "./names.ts";
import { NOT_BEGUN } from "./notes.ts";
import { arrived } from "./results.ts";
import type { StepResult } from "./transcript.ts";

type Output = NonNullable<ToolExecutionResult["output"]>;

/** What Claude Code's results are made of, as Durable keeps it. */
function outputOf(content: unknown): Output {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [{ type: "text", text: "" }];
  return (
    content as {
      type: string;
      text?: string;
      tool_name?: string;
      source?: { type: string; media_type: string; data: string };
    }[]
  ).flatMap((part): Output => {
    if (part.type === "text") return [{ type: "text", text: part.text ?? "" }];
    if (part.type === "image" && part.source?.type === "base64")
      return [
        {
          type: "image",
          data: part.source.data,
          mimeType: part.source.media_type,
        },
      ];
    return [{ type: "text", text: `[${part.type}]` }];
  });
}

const words = (output: Output | undefined): string =>
  (output ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");

/** The value for scripts that some tools promise with their result. */
function valueFor(tool: string, output: Output): JsonValue | undefined {
  if (tool === "bash")
    return { output: words(output), truncated: false, exitCode: 0 };
  if (tool !== "read") return undefined;
  const picture = output.find((part) => part.type === "image");
  return picture === undefined ? words(output) : { ...picture };
}

const resultOf = (tool: string, step: StepResult): ToolExecutionResult => {
  const output = outputOf(step.content);
  const value = step.isError ? undefined : valueFor(tool, output);
  return {
    output,
    ...(value === undefined ? {} : { structuredOutput: value }),
    ...(step.isError ? { isError: true } : {}),
  };
};

const run = async (
  claude: ClaudeCode,
  tool: string,
  args: Record<string, unknown>,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> =>
  resultOf(
    tool,
    await claude.run(
      api.callId,
      args,
      (line) => api.output(`${line}\n`),
      context.abortSignal,
    ),
  );

/** Steps with no name of their own in Workstation: Claude Code's skills, its MCP servers' tools and those of plugins. */
export function claudeStepGroup(
  claude: () => ClaudeCode | undefined,
): ToolGroupEntry {
  const step = defineTool({
    name: OTHER_STEP,
    description: "A step Claude Code takes with a tool of its own.",
    parameters: obj(
      { tool: str(), input: obj({}, { open: true }) },
      { open: true },
    ),
    execute: async (args, api, context) => {
      const code = claude();
      return code === undefined
        ? resultOf(OTHER_STEP, { content: NOT_BEGUN, isError: true })
        : run(code, OTHER_STEP, args, api, context);
    },
  }) as unknown as ToolRegistration;
  return {
    id: "claude-code",
    name: "Claude Code's own",
    description:
      "Skills, plugins and MCP servers set up in Claude Code itself.",
    kind: "builtin",
    needsFolder: false,
    unlisted: true,
    ofProgram: true,
    tools: [
      {
        name: OTHER_STEP,
        label: "Claude Code's own tools",
        description: "What Claude Code brings: its skills and MCP servers.",
        enabledByDefault: true,
      },
    ],
    extension: { name: "workstation-claude-step", tools: [step] },
    registrations: [step],
  };
}

const OURS = [...DONE_THERE].filter((name) => name !== OTHER_STEP);

/** Installed first: what came of a step that was under way when Core stopped, for all others to look at. */
export const cutOffSteps = (claude: ClaudeCode): Extension =>
  defineExtension({
    name: "workstation-claude-cut-off",
    hooks: [
      hook(ToolTask, {
        afterTool: async (call, result) => {
          const known = claude.callOf(call.id);
          const cut = result.diagnostics?.some(
            ({ code }) => code === "interrupted" || code === "restart_limit",
          );
          return known?.own === false && known.started && cut === true
            ? resultOf("", await claude.cameOf(call.id))
            : undefined;
        },
      }),
    ],
  });

/** Installed last, so that it hears what every other hook made of a call. */
export function claudeExtension(
  claude: ClaudeCode,
  tools: readonly ToolRegistration[],
): Extension {
  return defineExtension({
    name: "workstation-claude-code",
    wraps: tools
      .filter(({ name }) => OURS.includes(name))
      .map((known) =>
        wrapTool(known, (tool) => ({
          ...tool,
          execute: async (args, api, context) => {
            const call = claude.callOf(api.callId);
            if (call === undefined || call.own)
              return tool.execute(args, api, context);
            // Core came back before the step was let go, so nothing did it: Workstation does what it can itself.
            if (!claude.isLive(api.callId) && !call.started)
              return tool.name === "agent"
                ? resultOf(tool.name, { content: NOT_BEGUN, isError: true })
                : tool.execute(args, api, context);
            return run(
              claude,
              tool.name,
              args as Record<string, unknown>,
              api,
              context,
            );
          },
        })),
      ),
    hooks: [
      hook(GenerationTask, {
        beforeProviderRequest: ({ model, payload }, api) =>
          model.api === CLAUDE_CODE
            ? {
                payload: {
                  ...(payload as object),
                  conversation: Number(api.conversationId),
                },
              }
            : undefined,
      }),
      hook(ToolTask, {
        beforeTool: async (call) => {
          if (claude.callOf(call.id)?.own !== true) return undefined;
          // It is only announced yet. Claude Code may still turn it down, for arguments that do not fit.
          const refused = await claude.arrival(call.id);
          return refused === undefined
            ? undefined
            : { block: words(outputOf(refused.content)) };
        },
        afterTool: async (call, result) => {
          const known = claude.callOf(call.id);
          if (known === undefined) return undefined;
          if (!known.own && known.started) {
            await claude.remark(call.id, call.name, words(result.output));
            return undefined;
          }
          claude.finish(call.id, contentOf(result), result.isError === true);
          return undefined;
        },
      }),
    ],
  });
}

/** A result as MCP has it: with the remarks Durable adds for the model. */
function contentOf(result: ToolExecutionResult): Output {
  const remarks = (result.diagnostics ?? []).map(({ message }) => message);
  const output = result.output ?? [];
  return remarks.length === 0 || words(output) !== ""
    ? [...output]
    : [...output, { type: "text", text: remarks.join("\n") }];
}

/** What the owner's hooks made of the steps Claude Code took. */
export const stepsTaken = (claude: ClaudeCode): TakesSteps => ({
  lookedAt: (id, got) => {
    const looked = claude.lookedAt(id);
    if (!looked?.now || !arrived(got, looked.now)) return looked;
    const { now: _, ...rest } = looked;
    return rest;
  },
  shortUntil: (conversation) => claude.saved.of(conversation)?.short ?? 0,
});
