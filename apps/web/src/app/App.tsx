// The app: the sign-in page when signed out, otherwise the shell with its sidebars, the conversation or
// Preferences in the middle, and the status bar.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { useCallback, useEffect, useState } from "react";
import { CommandProvider } from "@/commands/CommandProvider.tsx";
import { SignedOut } from "@/features/account/SignedOut.tsx";
import { ThemePicker } from "@/features/appearance/ThemePicker.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { ConversationsPanel } from "@/features/conversations/ConversationsPanel.tsx";
import { MachinesPanel } from "@/features/machines/MachinesPanel.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { ModelPicker } from "@/features/models/ModelPicker.tsx";
import { type QuickPick, QuickPicks } from "@/features/models/QuickPicks.tsx";
import { ThinkingPicker } from "@/features/models/ThinkingPicker.tsx";
import { CommandPalette } from "@/features/palette/CommandPalette.tsx";
import { PreferencesNav } from "@/features/preferences/PreferencesNav.tsx";
import { PreferencesPage } from "@/features/preferences/PreferencesPage.tsx";
import {
  PreferencesProvider,
  usePreferences,
} from "@/features/preferences/use-preferences.tsx";
import { StudiosPanel } from "@/features/studios/StudiosPanel.tsx";
import { appearanceFrom, setAppearance } from "@/lib/theme.ts";
import { AppCommands } from "./commands.ts";
import { PrimarySidebar } from "./PrimarySidebar.tsx";
import { RightSidebar } from "./RightSidebar.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { type Activity, ShellLayout, useShell } from "./shell.tsx";

type Conversation = ReturnType<typeof useConversation>;

export default function App() {
  const conversation = useConversation();
  if (conversation.status === "signed-out") return <SignedOut />;
  return (
    <PreferencesProvider fromCore={conversation.preferences}>
      <Workbench conversation={conversation} />
    </PreferencesProvider>
  );
}

function Workbench({ conversation }: { conversation: Conversation }) {
  const preferences = usePreferences();
  const values = preferences.preferences?.values;
  useEffect(() => setAppearance(appearanceFrom(values)), [values]);
  const [themePicker, setThemePicker] = useState(false);
  const openThemePicker = useCallback(() => setThemePicker(true), []);
  const [quickPick, setQuickPick] = useState<QuickPick>();
  return (
    <CommandProvider userRules={preferences.preferences?.keybindings}>
      <ShellLayout
        primary={
          <PrimarySidebar
            status={conversation.status}
            busy={conversation.live.busy}
          />
        }
        secondary={(activity, tab) => (
          <Secondary
            activity={activity}
            tab={tab}
            conversation={conversation}
          />
        )}
        main={(tab) =>
          tab === undefined ? (
            <Chat
              conversation={conversation}
              composerControls={
                <ComposerControls conversation={conversation} />
              }
            />
          ) : (
            <Preferences tab={tab} conversation={conversation} />
          )
        }
        right={<RightSidebar />}
        statusBar={
          <>
            <AppCommands
              onSelectTheme={openThemePicker}
              onQuickPick={setQuickPick}
            />
            <ModelQuickPicks
              pick={quickPick}
              onClose={() => setQuickPick(undefined)}
              conversation={conversation}
            />
            <CommandPalette />
            <ThemePicker open={themePicker} onOpenChange={setThemePicker} />
            <StatusBar
              status={conversation.status}
              busy={conversation.live.busy}
            />
          </>
        }
      />
    </CommandProvider>
  );
}

function Secondary({
  activity,
  tab,
  conversation,
}: {
  activity: Activity;
  tab: PreferenceTab;
  conversation: Conversation;
}) {
  const shell = useShell();
  const closeDrawer = () => {
    if (shell.narrow) shell.close("secondary");
  };
  switch (activity) {
    case "machines":
      return (
        <MachinesPanel
          status={conversation.status}
          onShowBrowsers={() => shell.openPreferences("account")}
        />
      );
    case "conversations":
      return (
        <ConversationsPanel
          machineName={LOCAL_MACHINE.name}
          busy={conversation.live.busy}
          selected={shell.preferencesTab === undefined}
          onSelect={() => {
            shell.closePreferences();
            closeDrawer();
          }}
        />
      );
    case "studios":
      return <StudiosPanel machineName={LOCAL_MACHINE.name} />;
    case "preferences":
      return (
        <PreferencesNav
          tab={tab}
          onTab={(next) => {
            shell.openPreferences(next);
            closeDrawer();
          }}
          onClose={() => {
            shell.closePreferences();
            closeDrawer();
          }}
        />
      );
  }
}

function Preferences({
  tab,
  conversation,
}: {
  tab: NonNullable<ReturnType<typeof useShell>["preferencesTab"]>;
  conversation: Conversation;
}) {
  const shell = useShell();
  return (
    <PreferencesPage
      tab={tab}
      onTab={shell.openPreferences}
      onClose={shell.closePreferences}
      providers={conversation.providers}
      status={conversation.status}
    />
  );
}

function ComposerControls({ conversation }: { conversation: Conversation }) {
  const shell = useShell();
  return (
    <>
      <ModelPicker
        compact
        state={conversation.providers}
        onManage={() => shell.openPreferences("providers")}
      />
      <ThinkingPicker state={conversation.providers} />
    </>
  );
}

function ModelQuickPicks({
  pick,
  onClose,
  conversation,
}: {
  pick: QuickPick | undefined;
  onClose: () => void;
  conversation: Conversation;
}) {
  const shell = useShell();
  return (
    <QuickPicks
      open={pick}
      onClose={onClose}
      state={conversation.providers}
      onManage={() => shell.openPreferences("providers")}
    />
  );
}
