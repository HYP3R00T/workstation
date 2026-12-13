// Workstation's own commands: one declaration each, reachable from the palette, keys, and (for a curated few) slash names.
import { useMemo } from "react";
import {
  useCommands,
  useContextKey,
  useRegisterCommands,
} from "@/commands/CommandProvider.tsx";
import type { Choice, Command } from "@/commands/registry.ts";
import { signOut } from "@/features/account/sign-out.ts";
import type { QuickPick } from "@/features/models/QuickPicks.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { activeTheme } from "@/lib/theme.ts";
import { type Shell, useShell } from "./shell.tsx";

/** Focus the chat's message box. */
export function focusChatInput(): void {
  document.querySelector<HTMLElement>('[data-focus="chatInput"]')?.focus();
}

/** The model and thinking rows for the conversation in view, set by the app while it renders. */
export const quickPickChoices: {
  current: ((kind: QuickPick) => Choice[]) | undefined;
} = { current: undefined };

/** The latest shell and preferences, for commands declared once. */
const shellRef: { current: Shell | undefined } = { current: undefined };
const preferencesRef: {
  current: ReturnType<typeof usePreferences> | undefined;
} = { current: undefined };

/** Registers the app's commands and keeps the shell's context keys current. */
export function AppCommands({
  onSelectTheme,
  onQuickPick,
  onToggleCoordinator,
  coordinatorName = "the coordinator",
}: {
  onSelectTheme: () => void;
  onQuickPick: (pick: QuickPick) => void;
  onToggleCoordinator: () => void;
  /** The coordinator's own name, for its command. */
  coordinatorName?: string;
}) {
  const shell = useShell();
  preferencesRef.current = usePreferences();
  const { setPaletteOpen } = useCommands();
  useContextKey("primaryExpanded", shell.isOpen("primary"));
  useContextKey("secondaryOpen", shell.isOpen("secondary"));
  useContextKey("activity", shell.activity);
  useContextKey("rightPaneOpen", shell.isOpen("right"));
  useContextKey("panelOpen", shell.panelOpen);
  useContextKey("settingsOpen", shell.preferencesTab !== undefined);
  useContextKey("narrow", shell.narrow);

  const commands = useMemo<Command[]>(
    () => [
      {
        id: "palette.show",
        title: "Show all commands",
        category: "General",
        palette: false,
        keys: [{ key: "Mod+K" }, { key: "Mod+Shift+P" }],
        worksWhileTyping: true,
        run: () => setPaletteOpen(true),
      },
      {
        id: "coordinator.toggle",
        title: `Show or hide ${coordinatorName}`,
        category: "General",
        keys: [{ key: "Mod+I" }],
        worksWhileTyping: true,
        run: onToggleCoordinator,
      },
      {
        id: "view.togglePrimarySidebar",
        title: "Expand or shrink the primary sidebar",
        category: "View",
        keys: [{ key: "Mod+B" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.toggle("primary"),
      },
      {
        id: "view.showMachines",
        title: "Manage machines",
        category: "View",
        keys: [{ key: "Mod+Shift+M" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("machines"),
      },
      {
        id: "view.showConversations",
        title: "Show Conversations",
        category: "View",
        keys: [{ key: "Mod+Shift+E" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("conversations"),
      },
      {
        id: "view.showStudios",
        title: "Show Studios",
        category: "View",
        keys: [{ key: "Mod+Shift+S" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("studios"),
      },
      {
        id: "view.toggleSecondarySidebar",
        title: "Show or hide the side list",
        category: "View",
        keys: [{ key: "Mod+Shift+B" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.toggle("secondary"),
      },
      {
        id: "view.toggleRightPanel",
        title: "Toggle the right sidebar",
        category: "View",
        keys: [{ key: "Mod+Alt+B" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.toggle("right"),
      },
      {
        id: "view.togglePanel",
        title: "Show or hide the panel",
        category: "View",
        keys: [{ key: "Mod+Alt+J" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.togglePanel(),
      },
      {
        id: "models.select",
        title: "Select model",
        category: "Models",
        slash: ["/model"],
        choices: () => quickPickChoices.current?.("model") ?? [],
        keys: [{ key: "Mod+Alt+M" }],
        run: () => onQuickPick("model"),
      },
      {
        id: "models.selectThinking",
        title: "Set thinking level",
        category: "Models",
        slash: ["/thinking"],
        choices: () => quickPickChoices.current?.("thinking") ?? [],
        run: () => onQuickPick("thinking"),
      },
      {
        id: "models.open",
        title: "Connect providers and choose models",
        category: "Models",
        run: () => shellRef.current?.openPreferences("providers"),
      },
      {
        id: "account.open",
        title: "Show signed-in browsers",
        category: "Account",
        run: () => shellRef.current?.openPreferences("account"),
      },
      {
        id: "account.signOut",
        title: "Sign out of this browser",
        category: "Account",
        run: () => signOut(),
      },
      {
        id: "preferences.open",
        title: "Open preferences",
        category: "Preferences",
        slash: ["/settings"],
        keys: [{ key: "Mod+," }],
        worksWhileTyping: true,
        run: () => shellRef.current?.openPreferences(),
      },
      {
        id: "preferences.openKeyboard",
        title: "Open keyboard shortcuts",
        category: "Preferences",
        keys: [{ key: "Mod+Alt+K" }],
        run: () => shellRef.current?.openPreferences("keyboard"),
      },
      {
        id: "preferences.close",
        title: "Close preferences",
        category: "Preferences",
        when: "settingsOpen",
        keys: [
          {
            key: "Escape",
            when: "settingsOpen && !paletteOpen && !recordingKeys",
          },
        ],
        run: () => shellRef.current?.closePreferences(),
      },
      {
        id: "theme.select",
        title: "Select theme",
        category: "Appearance",
        keys: [{ key: "Mod+Alt+T" }],
        run: onSelectTheme,
      },
      {
        id: "theme.toggleMode",
        title: "Switch between light and dark",
        category: "Appearance",
        run: () =>
          preferencesRef.current?.set(
            "appearance.theme",
            activeTheme().mode === "dark" ? "light" : "dark",
          ),
      },
      {
        id: "theme.followSystem",
        title: "Follow the system's light or dark setting",
        category: "Appearance",
        run: () => preferencesRef.current?.set("appearance.theme", "system"),
      },
      {
        id: "chat.focusInput",
        title: "Focus the message box",
        category: "Chat",
        keys: [{ key: "/", when: "focus != 'chatInput' && !settingsOpen" }],
        run: () => {
          shellRef.current?.closePreferences();
          setTimeout(focusChatInput, 0);
        },
      },
    ],
    [
      setPaletteOpen,
      onSelectTheme,
      onQuickPick,
      onToggleCoordinator,
      coordinatorName,
    ],
  );
  shellRef.current = shell;
  useRegisterCommands(commands);
  return null;
}
