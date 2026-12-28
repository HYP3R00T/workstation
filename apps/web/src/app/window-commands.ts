// Tabs, and what stands beside a conversation, by key and from the palette. Keys that a browser keeps for its own tabs
// work in the desktop app only.
import { useMemo } from "react";
import { terminalFolder } from "@/app/tab/conversation-parts.tsx";
import type { Conversation } from "@/app/tab/talk.ts";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { toggleTerminal } from "@/features/apps/terminal/terminals.ts";
import { desktopApp } from "@/lib/desktop-app.ts";
import {
  ATHENA,
  closeTab,
  drop,
  itemOn,
  keyOf,
  leftOf,
  spaceIn,
  spaceKey,
  stepTab,
  swap,
} from "@/state/window/tab-moves.ts";
import {
  changeSpace,
  openNewTab,
  openSpace,
  setTabs,
  startDraftHere,
  tabsNow,
  toggleBeside,
  toggleRight,
} from "@/state/window/tabs.ts";

const inApp = (...keys: string[]) =>
  desktopApp === undefined ? {} : { keys: keys.map((key) => ({ key })) };

/** What is in front: the thing beside the conversation, then the project's page, then the tab. */
function closeFront() {
  const state = tabsNow();
  const key = spaceKey(state);
  if (key === undefined) return setTabs((now) => closeTab(now, now.on));
  const space = spaceIn(state, key);
  const item = itemOn(space);
  if (space.page !== undefined)
    changeSpace(key, (now) => ({ ...now, page: undefined }));
  else if (space.right && item !== undefined && item.type !== "terminal")
    changeSpace(key, (now) => drop(now, keyOf(item)));
  // A terminal goes on: only its cross ends it.
  else if (space.right) changeSpace(key, (now) => ({ ...now, right: false }));
  else setTabs((now) => closeTab(now, now.on));
}

export function WindowCommands({
  workspace,
}: {
  workspace: Conversation["workspace"];
}) {
  const name = workspace?.profile.name ?? "the coordinator";
  const commands = useMemo<Command[]>(
    () => [
      {
        id: "tab.new",
        keywords: "home open",
        title: "New tab",
        category: "Tabs",
        worksWhileTyping: true,
        ...inApp("Mod+T"),
        run: openNewTab,
      },
      {
        id: "tab.next",
        keywords: "switch cycle",
        title: "Next tab",
        category: "Tabs",
        worksWhileTyping: true,
        ...inApp("Mod+Tab"),
        run: () => setTabs((state) => stepTab(state, 1)),
      },
      {
        id: "tab.previous",
        keywords: "switch cycle back",
        title: "Previous tab",
        category: "Tabs",
        worksWhileTyping: true,
        ...inApp("Mod+Shift+Tab"),
        run: () => setTabs((state) => stepTab(state, -1)),
      },
      {
        id: "view.closeFront",
        keywords: "tab window leave hide pane",
        title: "Close what is in front",
        category: "Tabs",
        worksWhileTyping: true,
        ...inApp("Mod+W"),
        run: closeFront,
      },
      {
        id: "conversation.new",
        keywords: "chat thread start draft",
        title: "New conversation",
        category: "Conversation",
        worksWhileTyping: true,
        ...inApp("Mod+N"),
        run: startDraftHere,
      },
      {
        id: "coordinator.toggle",
        keywords: "assistant chat agent panel",
        title: `Open ${name}`,
        category: "General",
        keys: [{ key: "Mod+I" }],
        worksWhileTyping: true,
        run: () => openSpace(ATHENA),
      },
      {
        id: "coordinator.openSide",
        keywords: "assistant split pane beside side by side",
        title: `Open ${name} beside what is on screen`,
        category: "General",
        keys: [{ key: "Mod+J" }],
        worksWhileTyping: true,
        run: () => {
          if (workspace !== undefined) toggleBeside(workspace.coordinator);
        },
      },
      {
        id: "view.toggleRightPanel",
        keywords: "inspector details pane split overview",
        title: "Show or hide the right side",
        category: "View",
        keys: [{ key: "Mod+Alt+B" }, { key: "Mod+\\" }],
        worksWhileTyping: true,
        run: toggleRight,
      },
      {
        id: "view.swapSides",
        keywords: "exchange left right move",
        title: "Change places of the two conversations",
        category: "View",
        worksWhileTyping: true,
        run: () => {
          const key = spaceKey(tabsNow());
          if (key !== undefined) changeSpace(key, swap);
        },
      },
      {
        id: "view.toggleTerminal",
        keywords: "shell console command line",
        title: "Show or hide the terminal",
        category: "View",
        keys: [{ key: "Mod+`" }],
        worksWhileTyping: true,
        run: () => {
          const state = tabsNow();
          const key = spaceKey(state);
          const left =
            key === undefined ? undefined : leftOf(spaceIn(state, key));
          toggleTerminal(
            terminalFolder(
              workspace,
              left?.type === "conversation" ? left.of : undefined,
            ) ??
              workspace?.projects.find((item) => item.id === key)?.folders[0],
          );
        },
      },
    ],
    [workspace, name],
  );
  useRegisterCommands(commands);
  return null;
}
