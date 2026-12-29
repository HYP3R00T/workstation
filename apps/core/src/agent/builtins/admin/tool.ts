// How an admin tool is written: who may call it, the Admin mode it needs, and what it answers.

import type { AbilityCard, ToolInfo } from "@workstation/protocol";
import {
  ADMIN_MODES,
  type AdminMode,
  DEFAULT_ADMIN_MODE,
} from "@workstation/protocol/settings";
import { given } from "../../../base/shared/given.ts";
import {
  defineTool,
  type ToolExecutionResult,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { AskSignal } from "../../tools/ask.ts";
import { admin } from "../lent.ts";
import { type AdminToolName, neededMode } from "./admin-mode.ts";
import type { AdminOps } from "./ops.ts";
import type { Where } from "./scope.ts";

export const modeRank = (mode: AdminMode): number => ADMIN_MODES.indexOf(mode);

export const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});

export const refusal = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
  isError: true as const,
});

/** An argument this action cannot do without. */
export function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Give ${what}.`);
  return value;
}

type ToolArgs<Params extends object> = Parameters<
  ToolRegistration<Params>["execute"]
>[0];

export type ToolApi = Parameters<ToolRegistration["execute"]>[1];

export type ToolContext = Parameters<ToolRegistration["execute"]>[2];

export type ToolResult = Awaited<ReturnType<ToolRegistration["execute"]>>;

/** An admin tool as this file writes one: how the Tools page lists it, and what it does once the call may go on. */
type AdminTool<Args extends object> = Omit<
  ToolRegistration<Args>,
  "name" | "execute"
> & {
  name: AdminToolName;
  /** Its name and what it does, in the owner's words, on the Tools page. */
  label: string;
  summary: string;
  card?: AbilityCard;
  /** Only Athena is sent it; refused to a project's coordinator. */
  globalOnly?: boolean;
  /** Runs before the Admin mode check; a result it returns ends or parks the call. */
  first?(
    args: ToolArgs<Args>,
    ops: AdminOps,
    api: ToolApi,
    context: ToolContext,
  ): Promise<ToolResult | undefined>;
  /** Does it and says what happened, or asks first and waits. What it throws is the answer the model reads. */
  act(
    args: ToolArgs<Args>,
    w: Where,
    ops: AdminOps,
    api: ToolApi,
    context: ToolContext,
  ): Promise<string | ToolResult> | string;
};

/** How the Tools page lists each admin tool, by name. */
export const LISTED = new Map<string, ToolInfo>();

export function adminTool<Args extends object>({
  label,
  summary,
  card,
  globalOnly,
  first,
  act,
  ...tool
}: AdminTool<Args>): ToolRegistration<Args> {
  LISTED.set(tool.name, {
    name: tool.name,
    label,
    description: summary,
    enabledByDefault: false,
    ...given({ card, athenaOnly: globalOnly }),
  });
  return defineTool<Args>({
    ...tool,
    async execute(args, api, context) {
      const ops = admin.ops;
      const scope = ops?.scopeOf(api.conversationId);
      if (ops === undefined || scope === undefined)
        return refusal("Admin tools are only for a coordinator.");
      if (globalOnly === true && scope.kind !== "global")
        return refusal("Only the global coordinator can do this.");
      const ended =
        (await first?.(args, ops, api, context)) ??
        (scope.kind === "global"
          ? await blockedByMode(
              neededMode(tool.name, args as Record<string, unknown>),
              ops,
              api,
              context,
            )
          : undefined);
      if (ended !== undefined) return ended;
      try {
        const w = {
          workspace: ops.host.workspace(),
          scope,
          caller: api.conversationId,
        };
        const done = await act(args, w, ops, api, context);
        return typeof done === "string" ? text(done) : done;
      } catch (error) {
        return refusal(
          error instanceof Error ? error.message : "That did not work.",
        );
      }
    },
  });
}

/** Why Admin mode stops this call, or undefined when it may go on. Too low, it parks and asks the owner on a card. */
export async function blockedByMode(
  required: Exclude<AdminMode, "off">,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<ToolResult | undefined> {
  const current = ops.adminMode?.() ?? DEFAULT_ADMIN_MODE;
  if (modeRank(current) >= modeRank(required)) return undefined;
  // Park like `ask_human`: a yes switches the mode so this same call goes on.
  const state = await api.readSignal(AskSignal, "answer", context);
  if (state === undefined)
    return { kind: "sleep" as const, signals: [AskSignal.key("answer")] };
  const answer = state.kind === "value" ? state.value : undefined;
  if (answer === undefined)
    return refusal("The Admin mode question expired unanswered.");
  if (
    answer.outcome !== "answered" ||
    answer.value !== true ||
    ops.setSetting === undefined
  )
    return refusal(
      `The owner did not switch Admin mode (it stays "${current}"). Do not ask again unless they tell you to.`,
    );
  await ops.setSetting("coordinator.adminMode", required);
  return undefined;
}
