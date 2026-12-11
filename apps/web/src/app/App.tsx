// The app: the sign-in page when signed out, otherwise the shell with its sidebars, the conversation or
// Preferences in the middle, and the status bar.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { useCallback, useEffect, useRef, useState } from "react";
import { CommandProvider } from "@/commands/CommandProvider.tsx";
import { SignedOut } from "@/features/account/SignedOut.tsx";
import { ThemePicker } from "@/features/appearance/ThemePicker.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { ConversationsPanel } from "@/features/conversations/ConversationsPanel.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import {
  storedSelection,
  storeSelection,
} from "@/features/conversations/workspace.ts";
import { CoordinatorWindow } from "@/features/coordinator/CoordinatorWindow.tsx";
import { MachinesPanel } from "@/features/machines/MachinesPanel.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { ModelControl } from "@/features/models/ModelControl.tsx";
import { type QuickPick, QuickPicks } from "@/features/models/QuickPicks.tsx";
import { settingOf } from "@/features/models/ThinkingPicker.tsx";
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

type Conversation = ReturnType<typeof useConversation> & {
  /** Opens another conversation. */
  select: (id: number) => void;
  /** Opens a conversation just started from a draft, which the workspace may not list yet. */
  selectStarted: (id: number) => void;
  /** Opens a new conversation, in a section or on its own; Core keeps it once its first message is sent. */
  startDraft: (sectionId: string | undefined) => void;
  /** Where the new conversation open now will go. */
  draftSection: string | undefined;
};

const COORDINATOR_OPEN_KEY = "workstation.coordinator.open";

export default function App() {
  const [selected, setSelected] = useState<number | undefined>(storedSelection);
  const [draftSection, setDraftSection] = useState<string>();
  const stream = useConversation(selected);
  const select = useCallback((id: number) => {
    setSelected(id);
    storeSelection(id);
  }, []);
  const startDraft = useCallback((sectionId: string | undefined) => {
    setSelected(undefined);
    storeSelection(undefined);
    setDraftSection(sectionId);
  }, []);
  // A conversation deleted while open, or the coordinator (which has its own window): open a new one instead.
  // A conversation just started from a draft may be selected before the workspace that lists it arrives: it is not
  // missing, only not listed yet.
  const started = useRef<number>(undefined);
  const workspace = stream.workspace;
  useEffect(() => {
    if (workspace === undefined || selected === undefined) return;
    const listed = workspace.conversations.some((item) => item.id === selected);
    if (listed && started.current === selected) started.current = undefined;
    if (
      selected === workspace.coordinator ||
      (!listed && started.current !== selected)
    )
      startDraft(undefined);
  }, [workspace, selected, startDraft]);
  // A draft's section deleted meanwhile: it goes outside every project.
  useEffect(() => {
    if (
      workspace !== undefined &&
      draftSection !== undefined &&
      !workspace.sections.some((item) => item.id === draftSection)
    )
      setDraftSection(undefined);
  }, [workspace, draftSection]);
  if (stream.status === "signed-out") return <SignedOut />;
  const conversation: Conversation = {
    ...stream,
    conversationId: selected === undefined ? undefined : stream.conversationId,
    select,
    selectStarted: (id: number) => {
      started.current = id;
      select(id);
    },
    startDraft,
    draftSection,
  };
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
  const [coordinatorOpen, setCoordinatorOpen] = useState(
    () => localStorage.getItem(COORDINATOR_OPEN_KEY) === "true",
  );
  const toggleCoordinator = useCallback((open?: boolean) => {
    setCoordinatorOpen((current) => {
      const next = open ?? !current;
      localStorage.setItem(COORDINATOR_OPEN_KEY, String(next));
      return next;
    });
  }, []);
  const workspace = conversation.workspace;
  const coordinator = {
    profile: workspace?.profile,
    open: coordinatorOpen,
    toggle: () => toggleCoordinator(),
  };
  return (
    <CommandProvider userRules={preferences.preferences?.keybindings}>
      <ShellLayout
        primary={
          <PrimarySidebar
            status={conversation.status}
            busy={conversation.live.busy}
            coordinator={coordinator}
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
                <ComposerControls
                  conversation={conversation}
                  id={conversation.conversationId}
                />
              }
              {...(conversation.conversationId === undefined &&
              conversation.status !== "connecting"
                ? {
                    draft: {
                      title: <DraftTitle conversation={conversation} />,
                      start: async (text: string) => {
                        const result = await conversation.start(
                          conversation.draftSection,
                          text,
                        );
                        if ("error" in result) return result.error;
                        conversation.selectStarted(result.id);
                        return undefined;
                      },
                    },
                  }
                : {})}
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
              onToggleCoordinator={toggleCoordinator}
              {...(workspace === undefined
                ? {}
                : { coordinatorName: workspace.profile.name })}
            />
            {coordinatorOpen &&
            workspace !== undefined &&
            conversation.status !== "signed-out" ? (
              <CoordinatorWindow
                key={workspace.coordinator}
                coordinatorId={workspace.coordinator}
                profile={workspace.profile}
                composerControls={
                  <ComposerControls
                    conversation={conversation}
                    id={workspace.coordinator}
                  />
                }
                onClose={() => toggleCoordinator(false)}
              />
            ) : null}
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
              coordinator={coordinator}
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
          workspace={conversation.workspace}
          selectedId={conversation.conversationId}
          showing={shell.preferencesTab === undefined}
          onSelect={(id) => {
            conversation.select(id);
            shell.closePreferences();
            closeDrawer();
          }}
          onNew={(sectionId) => {
            conversation.startDraft(sectionId);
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
          coordinator={conversation.workspace?.profile}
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
      coordinator={conversation.workspace?.profile}
    />
  );
}

/** A new conversation's title: "New conversation", in its project when it has one. */
function DraftTitle({ conversation }: { conversation: Conversation }) {
  const section = conversation.workspace?.sections.find(
    (item) => item.id === conversation.draftSection,
  );
  const project = conversation.workspace?.projects.find(
    (item) => item.id === section?.projectId,
  );
  return (
    <span className="flex items-center gap-2">
      {project === undefined ? null : (
        <>
          <ProjectIcon icon={project.icon} color={project.color} />
          <span className="text-muted-foreground">{project.name}</span>
          <span className="text-muted-foreground/60">/</span>
        </>
      )}
      New conversation
    </span>
  );
}

/** The model control for one conversation, or for the defaults of a new one when `id` is undefined. */
function ComposerControls({
  conversation,
  id,
}: {
  conversation: Conversation;
  id: number | undefined;
}) {
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === id,
  );
  return (
    <ModelControl
      state={settingOf(conversation.providers, info)}
      conversation={info?.id}
    />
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
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === conversation.conversationId,
  );
  return (
    <QuickPicks
      open={pick}
      onClose={onClose}
      state={settingOf(conversation.providers, info)}
      conversation={info?.id}
    />
  );
}
