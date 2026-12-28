// What an MCP tool hands to a script beside its words: the data of its answer, in the shape the server says it has.

import type { ToolExecutionResult } from "../../../models/engine/durable.ts";
import {
  createMcpResultSchema,
  type Tool,
} from "../../../models/engine/mcp.ts";
import { compile, type JsonSchema } from "../../../models/engine/schema.ts";

export type Shape = {
  /** Of the whole answer: its blocks, and the data as `structuredContent`. */
  schema: object;
  fits: (data: unknown) => boolean;
};

/** The shape of a tool's data; undefined when it names none, or one that cannot be read. */
export function shapeOf({ outputSchema }: Tool): Shape | undefined {
  if (outputSchema === undefined) return undefined;
  const schema = createMcpResultSchema(outputSchema);
  try {
    const whole = compile(schema as JsonSchema, { unresolvedRefs: "reject" });
    return {
      schema,
      fits: (data) => whole.check({ content: [], structuredContent: data }),
    };
  } catch {
    return undefined;
  }
}

/** The answer of a call that did not work. */
export const failure = (text: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text }],
  isError: true as const,
});
