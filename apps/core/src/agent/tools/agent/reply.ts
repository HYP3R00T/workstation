// What a call of the `agent` tool may return: text, or a wait for an agent.
import type {
  ToolExecutionResult,
  ToolRegistration,
} from "../../../models/engine/durable.ts";

export type AgentResult = Awaited<ReturnType<ToolRegistration["execute"]>>;

/** Plain text as a tool result. */
export const reply = (text: string, isError = false): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  ...(isError ? { isError: true } : {}),
});
