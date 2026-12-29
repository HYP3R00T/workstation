// The commands of the open conversation: /compact, /reset, /stop, /continue, /review, /export and /export-html.

import { useMemo, useRef } from "react";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { exportConversation } from "@/components/export-conversation.tsx";
import { askedBranch } from "@/state/conversations/changes.ts";
import type { useConversation } from "./use-conversation.ts";

type Conversation = ReturnType<typeof useConversation>;

const COMMANDS: {
  id: string;
  title: string;
  slash: string;
  does: (conversation: Conversation) => Promise<string | undefined>;
}[] = [
  {
    id: "conversation.compact",
    title: "Summarize older messages (compact the context)",
    slash: "/compact",
    does: (conversation) => conversation.compact(),
  },
  {
    id: "conversation.reset",
    title: "Start a new context; the messages stay",
    slash: "/reset",
    does: (conversation) => conversation.reset(),
  },
  {
    id: "conversation.stop",
    title: "Stop the agent",
    slash: "/stop",
    does: (conversation) => conversation.stop(),
  },
  {
    id: "conversation.continue",
    title: "Continue the stopped or failed answer",
    slash: "/continue",
    does: (conversation) => conversation.continueAnswer(),
  },
  {
    id: "conversation.review",
    title: "Review what this branch changes",
    slash: "/review",
    does: async ({ conversationId }) => {
      askedBranch.set(conversationId);
      return undefined;
    },
  },
  ...(
    [
      ["markdown", "/export", "Export as Markdown"],
      ["html", "/export-html", "Export as a page"],
    ] as const
  ).map(([format, slash, title]) => ({
    id: `conversation.export.${format}`,
    title,
    slash,
    does: async ({ conversationId }: Conversation) =>
      conversationId === undefined
        ? undefined
        : exportConversation(conversationId, format),
  })),
];

/** Offers the commands while `on`: only the main conversation view owns them. */
export function useConversationCommands(
  conversation: Conversation,
  on: boolean,
  onProblem: (problem: string | undefined) => void,
): void {
  const latest = useRef({ conversation, onProblem });
  latest.current = { conversation, onProblem };
  const commands = useMemo<Command[]>(
    () =>
      !on
        ? []
        : COMMANDS.map(({ slash, does, ...command }) => ({
            ...command,
            category: "Conversation",
            slash: [slash],
            run: () => {
              const { conversation, onProblem } = latest.current;
              onProblem(undefined);
              void does(conversation).then(onProblem);
            },
          })),
    [on],
  );
  useRegisterCommands(commands);
}
