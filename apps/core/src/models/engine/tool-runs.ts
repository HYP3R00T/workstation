// What an agent did in a conversation: its tool calls and their output.
import { BACKGROUND_CONTEXT } from "./chord-context.ts";
import type { Conversation, Cursor } from "./durable.ts";

/**
 * Every tool call the agent made, oldest first, with its command (bash) or arguments and what it returned: for
 * grading a worker's report against what it did (conversation/workers/grade.ts). Output is cut to 4,000 characters a call.
 */
export async function toolRuns(
  conversation: Conversation,
): Promise<
  { name: string; command: string; output: string; isError: boolean }[]
> {
  const calls = new Map<string, { name: string; command: string }>();
  const runs: {
    name: string;
    command: string;
    output: string;
    isError: boolean;
  }[] = [];
  let cursor: Cursor | undefined;
  let scanned = 0;
  do {
    const page = await conversation.entries(
      { order: "ascending" },
      200,
      cursor,
      BACKGROUND_CONTEXT,
    );
    for (const entry of page.items)
      for (const raw of entry.model ?? []) {
        const message = raw as {
          role?: string;
          content?: unknown;
          toolCallId?: string;
          toolName?: string;
          isError?: boolean;
        };
        if (message.role === "assistant" && Array.isArray(message.content))
          for (const block of message.content as {
            type?: string;
            id?: string;
            name?: string;
            arguments?: unknown;
          }[]) {
            if (block.type !== "toolCall" || block.id === undefined) continue;
            const args = block.arguments as { command?: unknown } | undefined;
            calls.set(block.id, {
              name: block.name ?? "",
              command:
                typeof args?.command === "string"
                  ? args.command
                  : JSON.stringify(block.arguments ?? {}),
            });
          }
        if (message.role === "toolResult") {
          const call =
            message.toolCallId === undefined
              ? undefined
              : calls.get(message.toolCallId);
          const output = Array.isArray(message.content)
            ? (message.content as { type?: string; text?: string }[])
                .map((block) =>
                  block.type === "text" ? (block.text ?? "") : "",
                )
                .join("")
            : "";
          runs.push({
            name: call?.name ?? message.toolName ?? "",
            command: call?.command ?? "",
            output: output.slice(-4000),
            isError: message.isError === true,
          });
        }
      }
    scanned += page.items.length;
    cursor = page.next;
  } while (cursor !== undefined && scanned < 5_000);
  return runs;
}
