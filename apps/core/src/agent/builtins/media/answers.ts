// What the tools for sound and video say alike.
import type { ToolExecutionResult } from "../../../models/engine/durable.ts";
import { costOnly } from "../../../models/media/media.ts";

export const refusal = (why: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

export const usageOf = (total: number) => ({ usage: costOnly(total) });
