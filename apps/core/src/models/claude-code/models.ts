// The models Claude Code is offered with, and how hard they think.
import type { Logger } from "../../base/logging/logger.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import type { Api, Model, SimpleStreamOptions } from "../engine/ai.ts";
import { builtinModels } from "../engine/ai-providers.ts";
import { ACCOUNT_HEADER } from "../usage/plan-windows.ts";

export const CLAUDE_CODE = "claude-code";
/** The models Claude Code is offered with, best for everyday work first. */
export const MODELS: readonly string[] = [
  "claude-sonnet-5-6",
  "claude-opus-5-6",
  "claude-haiku-5-5",
  "claude-fable-5-2",
];
export const claudeModels = (): Model<Api>[] => {
  const all = builtinModels().getModels("anthropic");
  return MODELS.flatMap((id) => all.find((model) => model.id === id) ?? []).map(
    ({ headers: _, ...model }) =>
      ({
        ...model,
        name: model.name.replace(/^Claude /, ""),
        api: CLAUDE_CODE,
        provider: CLAUDE_CODE,
        baseUrl: "",
        // It takes low and up, and none of its models can be told not to think.
        thinkingLevelMap: {
          ...model.thinkingLevelMap,
          off: null,
          minimal: null,
        },
      }) as Model<Api>,
  );
};

export const effortOf = (
  model: Model<Api>,
  options: SimpleStreamOptions | undefined,
): string | undefined => {
  const level = options?.reasoning;
  if (level === undefined) return undefined;
  return model.thinkingLevelMap?.[level] ?? level;
};

const WINDOWS = { five_hour: "5h", seven_day: "7d" } as const;

/** The plan's use, told the way Claude's own answers tell it (models/usage/subscriptions.ts). */
export function limitHeaders(
  info: Record<string, unknown>,
): Record<string, string> {
  const windows = (info.unifiedWindows ?? {}) as Record<
    string,
    { utilization?: unknown; resetsAt?: unknown } | null | undefined
  >;
  return Object.fromEntries(
    Object.entries(WINDOWS).flatMap(([name, key]) => {
      // Both windows come together. The one a warning is about is also told by itself, by older versions only there.
      const window =
        windows[name] ?? (info.rateLimitType === name ? info : undefined);
      if (typeof window?.utilization !== "number") return [];
      const header = `anthropic-ratelimit-unified-${key}`;
      return [
        [`${header}-utilization`, String(window.utilization)],
        ...(typeof window.resetsAt === "number"
          ? [[`${header}-reset`, String(window.resetsAt)]]
          : []),
      ];
    }),
  );
}

export function tellLimits(
  info: Record<string, unknown>,
  account: string,
  model: Model<Api>,
  options: SimpleStreamOptions | undefined,
  log: Logger,
): void {
  const headers = { ...limitHeaders(info), [ACCOUNT_HEADER]: account };
  const told = async () =>
    options?.onResponse?.({ status: 200, headers }, model);
  inBackground(told(), log, "tell what is left of a Claude plan");
}
