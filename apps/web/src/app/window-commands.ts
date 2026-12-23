// The keys a browser keeps for its own tabs, in the desktop app: a new conversation, the next one, and closing what is
// in front. In a browser the commands are in the palette, without the keys.
import { useMemo, useRef } from "react";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { closeStudio, useStudios } from "@/features/studios/runtime.ts";
import { desktopApp } from "@/lib/desktop-app.ts";
import { closeProjectPage, useProjectPage } from "@/state/project-page.ts";
import { useShell } from "@/state/shell.ts";
import { openSide, sideNow } from "@/state/side.ts";
import type { Conversation } from "./App.tsx";
import { neighbour } from "./neighbour.ts";

const inApp = (...keys: string[]) =>
  desktopApp === undefined ? {} : { keys: keys.map((key) => ({ key })) };

export function WindowCommands({
  conversation,
}: {
  conversation: Conversation;
}) {
  const shell = useShell();
  const board = useProjectPage();
  const studio = useStudios().view;
  const latest = useRef({ conversation, shell, board, studio });
  latest.current = { conversation, shell, board, studio };
  const commands = useMemo<Command[]>(() => {
    const show = (open: (conversation: Conversation) => void) => {
      const { conversation, shell } = latest.current;
      closeProjectPage();
      open(conversation);
      shell.selectActivity("conversations");
    };
    const go = (step: 1 | -1) => {
      const { selected, workspace } = latest.current.conversation;
      const id = neighbour(workspace?.conversations ?? [], selected, step);
      if (id !== undefined) show((conversation) => conversation.select(id));
    };
    return [
      {
        id: "conversation.new",
        keywords: "chat thread start tab draft",
        title: "New conversation",
        category: "Conversation",
        worksWhileTyping: true,
        ...inApp("Mod+T", "Mod+N"),
        run: () => show((conversation) => conversation.startDraft(undefined)),
      },
      {
        id: "conversation.next",
        keywords: "switch tab older cycle",
        title: "Next conversation",
        category: "Conversation",
        worksWhileTyping: true,
        ...inApp("Mod+Tab"),
        run: () => go(1),
      },
      {
        id: "conversation.previous",
        keywords: "switch tab newer cycle back",
        title: "Previous conversation",
        category: "Conversation",
        worksWhileTyping: true,
        ...inApp("Mod+Shift+Tab"),
        run: () => go(-1),
      },
      {
        id: "view.closeFront",
        keywords: "tab window leave hide pane",
        title: "Close what is in front",
        category: "View",
        worksWhileTyping: true,
        ...inApp("Mod+W"),
        run: () => {
          const { shell, board, studio } = latest.current;
          if (shell.preferencesTab !== undefined) shell.closePreferences();
          else if (shell.activity === "studios" && studio !== undefined)
            closeStudio();
          else if (board !== undefined) closeProjectPage();
          else if (sideNow() !== undefined) openSide(undefined);
        },
      },
    ];
  }, []);
  useRegisterCommands(commands);
  return null;
}
