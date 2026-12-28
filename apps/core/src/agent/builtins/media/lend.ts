// What Core lends the tools for sound and video, and what they say alike.
import type { ToolExecutionResult } from "../../../models/engine/durable.ts";
import { costOnly, type Media } from "../../../models/media/media.ts";

/** Set when Core starts. */
export const mediaTools: { media: Media | undefined } = { media: undefined };

export const refusal = (why: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

export const usageOf = (total: number) => ({ usage: costOnly(total) });
