// Workstation's own commands: one declaration each, reachable from the palette, keys, and (for a curated few) slash names.
import { useMemo } from "react";
import {
  useCommands,
  useContextKey,
  useRegisterCommands,
} from "@/commands/CommandProvider.tsx";
import type { Choice, Command } from "@/commands/registry.ts";
import { reportProblem } from "@/components/ReportProblem.tsx";
import { askToStopEverything } from "@/components/StopEverything.tsx";
import type { QuickPick } from "@/features/agent/models/QuickPicks.tsx";
import { signOut } from "@/features/settings/account/sign-out.ts";
import { openShortcutSheet } from "@/features/window/palette/ShortcutSheet.tsx";
import { activeTheme } from "@/lib/theme.ts";
import { here } from "@/lib/window-words.ts";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { focusChatInput } from "@/state/window/chat-input.ts";
import { type Shell, useShell } from "@/state/window/shell.ts";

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
}: {
  onSelectTheme: () => void;
  onQuickPick: (pick: QuickPick) => void;
}) {
  const shell = useShell();
  preferencesRef.current = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  const { setPaletteOpen } = useCommands();
  useContextKey("settingsOpen", shell.preferencesTab !== undefined);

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
        id: "work.stopEverything",
        keywords: "halt cancel abort kill all agents workers commands",
        title: "Stop everything",
        category: "General",
        run: askToStopEverything,
      },
      {
        id: "view.showStudios",
        keywords: "apps tools workspaces",
        title: "Show Studios",
        category: "View",
        keys: [{ key: "Mod+Shift+S" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("studios"),
      },
      {
        id: "view.showHome",
        keywords: "dashboard overview start working waiting projects",
        title: "Show Home",
        category: "View",
        keys: [{ key: "Mod+Shift+H" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("home"),
      },
      {
        id: "view.showInbox",
        keywords: "reports notifications worker schedule arrived unread",
        title: "Show Inbox",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("inbox"),
      },
      {
        id: "view.showSchedules",
        keywords: "reminders recurring cron timer repeat later",
        title: "Show Schedules",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("schedules"),
      },
      {
        id: "view.showArtifacts",
        keywords: "mockups mock-up slides pages designs previews",
        title: "Show Artifacts",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("artifacts"),
      },
      {
        id: "view.showActivity",
        keywords: "resources processes errors load cpu memory",
        title: "Show Activity",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("activity"),
      },
      {
        id: "view.showUsage",
        keywords: "usage cost spend tokens models",
        title: "Show Usage",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("usage"),
      },
      {
        id: "view.showComponents",
        keywords: "gallery ui components design system",
        title: "Show the component gallery",
        category: "View",
        worksWhileTyping: true,
        run: () => shellRef.current?.selectActivity("gallery"),
      },
      {
        id: "view.toggleSecondarySidebar",
        keywords: "list pane navigation sidebar",
        title: "Show or hide the projects",
        category: "View",
        keys: [{ key: "Mod+B" }, { key: "Mod+Shift+B" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.list.toggle(),
      },
      {
        id: "models.select",
        keywords: "llm switch change ai",
        title: "Select model",
        category: "Models",
        slash: ["/model"],
        choices: () => quickPickChoices.current?.("model") ?? [],
        keys: [{ key: "Mod+Alt+M" }],
        run: () => onQuickPick("model"),
      },
      {
        id: "models.selectThinking",
        keywords: "reasoning effort depth think",
        title: "Set thinking level",
        category: "Models",
        slash: ["/thinking"],
        choices: () => quickPickChoices.current?.("thinking") ?? [],
        run: () => onQuickPick("thinking"),
      },
      // Claude Code has accounts of its own.
      ...(onClaudeCode
        ? []
        : [
            {
              id: "models.open",
              keywords: "providers api key login openai anthropic",
              title: "Connect providers and choose models",
              category: "Models",
              run: () => shellRef.current?.openPreferences("providers"),
            },
          ]),
      {
        id: "account.open",
        keywords:
          "phone android qr code computer laptop tablet home network wifi tailscale sessions devices browsers security sign out",
        title: "Connect a device",
        category: "Account",
        run: () => shellRef.current?.openPreferences("connect"),
      },
      {
        id: "account.signOut",
        keywords: "logout log out signout leave",
        title: `Sign out of ${here}`,
        category: "Account",
        run: () => signOut(),
      },
      {
        id: "preferences.open",
        keywords: "settings options configuration config",
        title: "Open preferences",
        category: "Preferences",
        slash: ["/settings"],
        keys: [{ key: "Mod+," }],
        worksWhileTyping: true,
        run: () => shellRef.current?.openPreferences(),
      },
      {
        id: "preferences.openKeyboard",
        keywords: "keybindings hotkeys keys bindings",
        title: "Open keyboard shortcuts",
        category: "Preferences",
        keys: [{ key: "Mod+Alt+K" }],
        run: () => shellRef.current?.openPreferences("keyboard"),
      },
      {
        id: "view.toggleFocus",
        keywords: "zen distraction free hide sidebars panels",
        title: "Focus on the conversation, or bring the panes back",
        category: "View",
        keys: [{ key: "Mod+Shift+F" }],
        worksWhileTyping: true,
        run: () => shellRef.current?.toggleFocus(),
      },
      {
        id: "help.shortcuts",
        keywords: "keys hotkeys cheat sheet keyboard help bindings",
        title: "Show keyboard shortcuts",
        category: "General",
        keys: [{ key: "Mod+/" }],
        worksWhileTyping: true,
        run: openShortcutSheet,
      },
      {
        id: "help.reportProblem",
        keywords: "bug issue error feedback github log help support",
        title: "Report a problem",
        category: "General",
        run: reportProblem,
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
        keywords: "appearance colour color palette look skin",
        title: "Select theme",
        category: "Appearance",
        keys: [{ key: "Mod+Alt+T" }],
        run: onSelectTheme,
      },
      {
        id: "theme.toggleMode",
        keywords: "dark mode light mode night day appearance",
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
        keywords: "auto automatic os appearance dark light",
        title: "Follow the system's light or dark setting",
        category: "Appearance",
        run: () => preferencesRef.current?.set("appearance.theme", "system"),
      },
      {
        id: "chat.focusInput",
        keywords: "type write prompt compose",
        title: "Focus the message box",
        category: "Chat",
        keys: [{ key: "/", when: "focus != 'chatInput' && !settingsOpen" }],
        run: () => {
          shellRef.current?.closePreferences();
          setTimeout(focusChatInput, 0);
        },
      },
    ],
    [setPaletteOpen, onSelectTheme, onQuickPick, onClaudeCode],
  );
  shellRef.current = shell;
  useRegisterCommands(commands);
  return null;
}
