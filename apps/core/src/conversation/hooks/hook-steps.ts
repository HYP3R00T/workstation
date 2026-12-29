// The steps of a conversation a hook would have seen, to try one on.
import type { HookEvent, Item } from "@workstation/protocol";
import type { HookInput } from "../../agent/hooks/run.ts";

export type Step = Omit<
  HookInput,
  "event" | "conversation" | "folder" | "helper"
>;

/** The steps in a page of a conversation that a moment is about. */
export function stepsIn(
  event: HookEvent,
  items: readonly Item[],
): { id: number; label: string; input: Step }[] {
  if (event === "before-tool" || event === "after-tool") {
    const calls = new Map<string, { name: string; args: unknown }>();
    for (const item of items)
      if (item.kind === "assistant")
        for (const block of item.blocks)
          if (block.type === "toolCall")
            calls.set(block.callId, {
              name: block.name,
              args: argumentsOf(block.arguments.text),
            });
    return items.flatMap((item) => {
      if (item.kind !== "toolResult") return [];
      const call = calls.get(item.callId);
      if (call === undefined) return [];
      const args = call.args as Record<string, unknown>;
      return [
        {
          id: item.id,
          label: `${call.name} ${JSON.stringify(args)}`,
          input: {
            tool: call.name,
            arguments: args,
            ...(event === "after-tool"
              ? {
                  result: item.output.text,
                  failed: item.isError === true,
                }
              : {}),
          },
        },
      ];
    });
  }
  const answers = event === "turn-end" || event === "helper-finish";
  return items.flatMap((item) => {
    const text =
      answers && item.kind === "assistant"
        ? item.blocks
            .flatMap((block) =>
              block.type === "text" ? [block.text.text] : [],
            )
            .join("\n")
        : !answers && item.kind === "user"
          ? item.text.text
          : "";
    return text.trim() === ""
      ? []
      : [{ id: item.id, label: text, input: { text } }];
  });
}

export function argumentsOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}
