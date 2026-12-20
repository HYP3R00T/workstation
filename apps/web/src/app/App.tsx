// The app: the sign-in page when signed out, otherwise the shell with its sidebars, the conversation or
// Preferences in the middle, and the status bar.

import type { Workspace } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  ErrorBoundary,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CommandProvider,
  useRegisterCommands,
} from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { SignedOut } from "@/features/account/SignedOut.tsx";
import {
  ActivityList,
  ActivityPage,
} from "@/features/activity/ActivityPage.tsx";
import { DEFAULT_FONT, useAppliedFonts } from "@/features/appearance/fonts.ts";
import { ThemePicker } from "@/features/appearance/ThemePicker.tsx";
import { AthenaFloat } from "@/features/athena/AthenaFloat.tsx";
import { AthenaKeeps, AthenaList } from "@/features/athena/AthenaPanels.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { StartContext } from "@/features/chat/StartContext.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { ConversationsPanel } from "@/features/conversations/ConversationsPanel.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { runState } from "@/features/conversations/run-state.ts";
import {
  placeOf,
  storedSelection,
  storeSelection,
} from "@/features/conversations/workspace.ts";
import type { CoordinatorControl } from "@/features/coordinator/control.ts";
import { GalleryNav } from "@/features/gallery/GalleryNav.tsx";
import { GalleryPage } from "@/features/gallery/GalleryPage.tsx";
import { HomeBackdrop, HomePage } from "@/features/home/HomePage.tsx";
import {
  InboxList,
  InboxPage,
  useNeedsYouCount,
} from "@/features/inbox/InboxPage.tsx";
import { useReadInbox } from "@/features/inbox/inbox.ts";
import { MachinesPanel } from "@/features/machines/MachinesPanel.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { ModelControl } from "@/features/models/ModelControl.tsx";
import {
  type QuickPick,
  QuickPicks,
  quickPickItems,
} from "@/features/models/QuickPicks.tsx";
import { settingOf } from "@/features/models/ThinkingPicker.tsx";
import { HistoryHost } from "@/features/navigation/HistoryHost.tsx";
import { useKeepAwake } from "@/features/notifications/keep-awake.ts";
import { useNotifications } from "@/features/notifications/use-notifications.ts";
import { CommandPalette } from "@/features/palette/CommandPalette.tsx";
import { ShortcutSheet } from "@/features/palette/ShortcutSheet.tsx";
import { Toolbox } from "@/features/panel/Toolbox.tsx";
import { PreferencesNav } from "@/features/preferences/PreferencesNav.tsx";
import { PreferencesPage } from "@/features/preferences/PreferencesPage.tsx";
import { revealSetting, searchEntries } from "@/features/preferences/search.ts";
import {
  PreferencesProvider,
  usePreferences,
} from "@/features/preferences/use-preferences.tsx";
import {
  closeProjectSettings,
  openProjectSettings,
  useProjectSettingsAsked,
  useProjectSettingsTarget,
} from "@/features/projects/open.ts";
import { ProjectPage } from "@/features/projects/ProjectPage.tsx";
import { ProjectSettings } from "@/features/projects/ProjectSettings.tsx";
import {
  closeProjectPage,
  openProjectPage,
  useProjectPage,
} from "@/features/projects/project-page.ts";
import { SchedulesPage } from "@/features/schedules/SchedulesPage.tsx";
import type { SetupTarget } from "@/features/setup/SetupPanel.tsx";
import {
  openStudio,
  refreshStudios,
  setStudioNavigator,
  useStudios,
} from "@/features/studios/runtime.ts";
import { StudioMain } from "@/features/studios/StudioMain.tsx";
import { StudiosGallery } from "@/features/studios/StudiosGallery.tsx";
import { StudiosList } from "@/features/studios/StudiosList.tsx";
import { SidePane } from "@/features/tabs/SidePane.tsx";
import { TabStrip } from "@/features/tabs/TabStrip.tsx";
import {
  addTab,
  closeTab,
  tabs as currentTabs,
  keepTabs,
  neighbour,
  openSide,
  type Tabs,
  useTabs,
} from "@/features/tabs/tabs.ts";
import { runInTerminal } from "@/features/terminal/panel.ts";
import { WithTerminal } from "@/features/terminal/WithTerminal.tsx";
import { UsageSpace } from "@/features/usage/UsageSpace.tsx";
import { useWelcomeDue, Welcome } from "@/features/welcome/Welcome.tsx";
import { appearanceFrom, setAppearance } from "@/lib/theme.ts";
import { AppCommands, quickPickChoices } from "./commands.ts";
import { Rail } from "./Rail.tsx";
import { SplitMain } from "./SplitMain.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { type Activity, type Shell, ShellLayout, useShell } from "./shell.tsx";

type Conversation = ReturnType<typeof useConversation> & {
  /** Opens another conversation. */
  select: (id: number) => void;
  /** Opens a conversation just started from a draft, which the workspace may not list yet. */
  selectStarted: (id: number) => void;
  /** Opens a new conversation, in a section or on its own; Core keeps it once its first message is sent. */
  startDraft: (sectionId: string | undefined) => void;
  /** Where the new conversation open now will go. */
  draftSection: string | undefined;
  /** The conversation asked for, which is shown once its snapshot is in. */
  selected: number | undefined;
};

export default function App() {
  const [selected, setSelected] = useState<number | undefined>(storedSelection);
  const [draftSection, setDraftSection] = useState<string>();
  const stream = useConversation(selected, undefined, true);
  const select = useCallback((id: number) => {
    setSelected(id);
    storeSelection(id);
  }, []);
  const startDraft = useCallback((sectionId: string | undefined) => {
    setSelected(undefined);
    storeSelection(undefined);
    setDraftSection(sectionId);
  }, []);
  // A conversation deleted while open: open a new one instead.
  // A conversation just started from a draft may be selected before the workspace that lists it arrives: it is not
  // missing, only not listed yet.
  const started = useRef<number>(undefined);
  const workspace = stream.workspace;
  useEffect(() => {
    if (workspace === undefined || selected === undefined) return;
    const listed = workspace.conversations.some((item) => item.id === selected);
    if (listed && started.current === selected) started.current = undefined;
    if (!listed && started.current !== selected) startDraft(undefined);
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
  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<number>).detail;
      if (typeof id === "number" && Number.isInteger(id) && id > 0) {
        started.current = id;
        select(id);
      }
    };
    window.addEventListener("workstation:open-conversation", onOpen);
    return () =>
      window.removeEventListener("workstation:open-conversation", onOpen);
  }, [select]);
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
    selected,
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
  useAppliedFonts(
    String(values?.["appearance.uiFont"] ?? DEFAULT_FONT.ui),
    String(values?.["appearance.codeFont"] ?? DEFAULT_FONT.code),
  );
  const [themePicker, setThemePicker] = useState(false);
  const openThemePicker = useCallback(() => setThemePicker(true), []);
  const [quickPick, setQuickPick] = useState<QuickPick>();
  const workspace = conversation.workspace;
  useNotifications(workspace?.conversations);
  useKeepAwake(workspace?.conversations);
  useReadInbox(workspace?.inbox, conversation.selected);
  const board = useProjectPage();
  // Inside a project, its icon colour is the accent, unless Appearance says otherwise.
  const accentProject = projectAccent(
    values,
    workspace,
    board?.projectId,
    conversation.selected,
  );
  useEffect(
    () =>
      setAppearance({
        ...appearanceFrom(values),
        ...(accentProject === undefined ? {} : { accent: accentProject }),
      }),
    [values, accentProject],
  );
  const studios = useStudios();
  /** A project page to show again once the conversation under it is back, when leaving the coordinator. */
  const reopenBoard = useRef<typeof board>(undefined);
  // Opening a conversation from anywhere (a card, the palette) leaves the board.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of conversation is the reason
  useEffect(() => {
    const again = reopenBoard.current;
    reopenBoard.current = undefined;
    if (again === undefined) closeProjectPage();
    else openProjectPage(again.projectId, again.tab);
  }, [conversation.selected]);
  /** Where the owner was before opening the coordinator, to go back to. */
  const beforeCoordinator = useRef<{
    selected: number | undefined;
    draftSection: string | undefined;
    activity: Activity;
    tab: PreferenceTab | undefined;
    board: typeof board;
  }>(undefined);
  const coordinatorShown = (shell: Shell) =>
    workspace !== undefined &&
    conversation.selected === workspace.coordinator &&
    shell.preferencesTab === undefined &&
    shell.activity !== "schedules" &&
    shell.activity !== "gallery" &&
    shell.activity !== "home" &&
    shell.activity !== "activity" &&
    shell.activity !== "usage" &&
    shell.activity !== "inbox" &&
    shell.activity !== "studios" &&
    board === undefined;
  const coordinator: CoordinatorControl = {
    profile: workspace?.profile,
    isOpen: coordinatorShown,
    leave: (shell) => {
      const before = beforeCoordinator.current;
      beforeCoordinator.current = undefined;
      if (
        before?.selected !== undefined &&
        before.selected !== workspace?.coordinator
      )
        conversation.select(before.selected);
      else conversation.startDraft(before?.draftSection);
      if (!shell.isOpen("secondary")) shell.toggle("secondary");
    },
    toggle: (shell) => {
      if (workspace === undefined) return;
      if (coordinatorShown(shell)) {
        const before = beforeCoordinator.current;
        beforeCoordinator.current = undefined;
        if (before === undefined) return;
        reopenBoard.current = before.board;
        if (before.selected !== undefined) conversation.select(before.selected);
        else conversation.startDraft(before.draftSection);
        if (before.tab !== undefined) shell.openPreferences(before.tab);
        else if (before.activity !== shell.activity)
          shell.selectActivity(before.activity);
        return;
      }
      beforeCoordinator.current = {
        selected: conversation.selected,
        draftSection: conversation.draftSection,
        activity: shell.activity,
        tab: shell.preferencesTab,
        board,
      };
      closeProjectPage();
      // Schedules, Components and Preferences show no conversation: the coordinator opens under Conversations.
      if (shell.activity !== "conversations" && shell.activity !== "machines")
        shell.selectActivity("conversations");
      conversation.select(workspace.coordinator);
    },
  };
  const chat = (
    <TabbedMain conversation={conversation}>
      <Chat
        conversation={conversation}
        onOpen={conversation.selectStarted}
        composerControls={
          <ComposerControls
            conversation={conversation}
            id={conversation.conversationId}
          />
        }
        {...(conversation.conversationId === undefined &&
        !conversation.loading &&
        conversation.status !== "connecting"
          ? {
              draft: {
                title: <DraftTitle conversation={conversation} />,
                context: (
                  <StartContext
                    workspace={workspace}
                    sectionId={conversation.draftSection}
                    onSection={conversation.startDraft}
                  />
                ),
                projectId: workspace?.sections.find(
                  (item) => item.id === conversation.draftSection,
                )?.projectId,
                start: async (text, images) => {
                  const result = await conversation.start(
                    conversation.draftSection,
                    text,
                    images,
                  );
                  if ("error" in result) return result.error;
                  conversation.selectStarted(result.id);
                  return undefined;
                },
              },
            }
          : {})}
      />
    </TabbedMain>
  );
  const studioView =
    studios.view !== undefined &&
    studios.loaded[studios.view.studio] !== undefined;
  const [studioChat, setStudioChatState] = useState(
    () => localStorage.getItem("workstation.studio.chat") === "true",
  );
  const setStudioChat = useCallback((open: boolean) => {
    setStudioChatState(open);
    localStorage.setItem("workstation.studio.chat", String(open));
  }, []);
  const needsYouCount = useNeedsYouCount(workspace);
  // null until the workspace arrives, so a set-up owner never sees Welcome flash.
  const welcomeDue = useWelcomeDue(
    workspace === undefined ? null : workspace.personalization?.nickname,
  );
  /** The shell, for callbacks made outside it (Home's composer, Inbox and Activity). */
  const shellRef = useRef<Shell | undefined>(undefined);
  return (
    <CommandProvider userRules={preferences.preferences?.keybindings}>
      <ShellLayout
        primary={
          <Rail
            coordinator={coordinator}
            needsYou={needsYouCount}
            nickname={workspace?.personalization?.nickname}
          />
        }
        backdrop={(activity, tab) =>
          activity === "home" && tab === undefined ? (
            <HomeBackdrop />
          ) : undefined
        }
        // Home and Schedules are pages of their own; every other area has its list in the side column.
        secondary={(activity, tab) =>
          activity === "schedules" || activity === "home" ? undefined : (
            <ErrorBoundary where="list" key={activity}>
              <Secondary
                activity={activity}
                tab={tab}
                conversation={conversation}
              />
            </ErrorBoundary>
          )
        }
        main={(tab, activity) => (
          <WithTerminal
            cwd={terminalFolder(workspace, conversation.selected)}
            commands={
              placeOf(workspace, conversation.selected).project?.commands ?? []
            }
          >
            <ErrorBoundary
              where="main"
              key={
                tab ??
                (activity === "gallery" ||
                activity === "schedules" ||
                activity === "home" ||
                activity === "inbox" ||
                activity === "activity" ||
                activity === "usage"
                  ? activity
                  : activity === "studios"
                    ? studioView
                      ? "studio"
                      : "studios"
                    : board !== undefined
                      ? `project:${board.projectId}`
                      : "conversation")
              }
            >
              {activity === "home" && tab === undefined ? (
                <HomePage
                  workspace={workspace}
                  onOpen={(id) => {
                    closeProjectPage();
                    conversation.select(id);
                  }}
                  providers={conversation.providers}
                  onStartLoose={async (text, images) => {
                    const result = await conversation.start(
                      undefined,
                      text,
                      images,
                    );
                    if ("error" in result) return result.error;
                    closeProjectPage();
                    conversation.selectStarted(result.id);
                    shellRef.current?.selectActivity("conversations");
                    return undefined;
                  }}
                />
              ) : activity === "inbox" && tab === undefined ? (
                <InboxPage
                  workspace={workspace}
                  onOpen={(id) => {
                    closeProjectPage();
                    conversation.select(id);
                    shellRef.current?.selectActivity("conversations");
                  }}
                />
              ) : activity === "activity" && tab === undefined ? (
                <ActivityPage
                  workspace={workspace}
                  onOpen={(id) => {
                    closeProjectPage();
                    conversation.select(id);
                    shellRef.current?.selectActivity("conversations");
                  }}
                />
              ) : activity === "usage" && tab === undefined ? (
                <UsageSpace />
              ) : activity === "gallery" ? (
                <GalleryPage />
              ) : activity === "schedules" ? (
                <SchedulesPage workspace={workspace} />
              ) : activity === "studios" && tab === undefined && studioView ? (
                // A studio's screen, full-bleed; its conversation opens beside it on demand.
                <SplitMain
                  panel={chat}
                  open={studioChat}
                  onOpenChange={setStudioChat}
                >
                  <StudioMain
                    chatOpen={studioChat}
                    onToggleChat={() => setStudioChat(!studioChat)}
                  />
                </SplitMain>
              ) : activity === "studios" && tab === undefined ? (
                <StudiosGallery />
              ) : tab === undefined && board !== undefined ? (
                <ProjectPage
                  workspace={workspace}
                  projectId={board.projectId}
                  tab={board.tab}
                  onOpen={(id) => {
                    closeProjectPage();
                    conversation.select(id);
                  }}
                  onNew={(sectionId) => {
                    closeProjectPage();
                    conversation.startDraft(sectionId);
                  }}
                />
              ) : tab === undefined ? (
                chat
              ) : (
                <Preferences tab={tab} conversation={conversation} />
              )}
            </ErrorBoundary>
          </WithTerminal>
        )}
        hideRight={
          conversation.conversationId === undefined ||
          board !== undefined ||
          studioView
        }
        right={
          <ErrorBoundary where="sidebar">
            {workspace !== undefined &&
            conversation.selected === workspace.coordinator ? (
              <AthenaKeeps workspace={workspace} />
            ) : (
              <Toolbox
                conversationId={conversation.conversationId}
                workspace={workspace}
                items={conversation.items}
                setup={setupTarget(conversation)}
                usage={conversation.live.usage}
                onSideChat={
                  conversation.conversationId === undefined
                    ? undefined
                    : () =>
                        void conversation.fork("side").then((result) => {
                          if ("id" in result) openSide(result.id);
                        })
                }
                onFork={
                  conversation.items.length === 0
                    ? undefined
                    : () => {
                        const last = conversation.items.at(-1);
                        if (last === undefined) return;
                        void conversation.fork(last.id).then((result) => {
                          if ("id" in result)
                            conversation.selectStarted(result.id);
                        });
                      }
                }
              />
            )}
          </ErrorBoundary>
        }
        statusBar={
          <>
            <AppCommands
              onSelectTheme={openThemePicker}
              onQuickPick={setQuickPick}
              onToggleCoordinator={coordinator.toggle}
              {...(workspace === undefined
                ? {}
                : { coordinatorName: workspace.profile.name })}
            />
            <ModelQuickPicks
              pick={quickPick}
              onClose={() => setQuickPick(undefined)}
              conversation={conversation}
            />
            <ProjectSettingsHost conversation={conversation} />
            <HistoryHost
              coordinator={workspace?.coordinator}
              selected={conversation.selected}
              draftSection={conversation.draftSection}
              select={conversation.select}
              startDraft={conversation.startDraft}
            />
            <StudiosHost conversation={conversation} />
            {welcomeDue && workspace !== undefined ? (
              <Welcome
                profile={workspace.profile}
                nickname={workspace.personalization?.nickname}
              />
            ) : null}
            <CommandPalette
              threads={(workspace?.conversations ?? [])
                .filter(
                  (item) =>
                    item.archived !== true && item.coordinatorOf === undefined,
                )
                .map((item) => ({
                  id: item.id,
                  title: item.title,
                  where: placeOf(workspace, item.id).project?.name ?? "Loose",
                  state: runState(item, false).kind,
                }))}
              studios={(studios.list?.studios ?? []).map((item) => ({
                id: item.id,
                name: item.name,
                state: !item.enabled
                  ? "off"
                  : item.running
                    ? "awake"
                    : "asleep",
              }))}
              onThread={(id) => {
                closeProjectPage();
                conversation.select(id);
                shellRef.current?.selectActivity("conversations");
              }}
              onStudio={(id) => {
                const screen = studios.loaded[id]?.screens[0];
                shellRef.current?.selectActivity("studios");
                if (screen !== undefined)
                  openStudio({ studio: id, screen: screen.id, params: {} });
              }}
            />
            <ShortcutSheet />
            <ThemePicker open={themePicker} onOpenChange={setThemePicker} />
            <AthenaFloat
              workspace={workspace}
              sees={(shell) =>
                seesText(shell, workspace, conversation, board, studios)
              }
              onOpenFull={() => {
                if (shellRef.current !== undefined)
                  coordinator.toggle(shellRef.current);
              }}
              composerControls={(other) => (
                <ComposerControls
                  conversation={other}
                  id={workspace?.coordinator}
                />
              )}
            />
            <ShellRef target={shellRef} />
            <StatusBar
              status={conversation.status}
              busy={conversation.live.busy}
              workspace={workspace}
              conversationId={conversation.conversationId}
              usage={conversation.live.usage}
              onOpen={(id) => {
                closeProjectPage();
                conversation.select(id);
                shellRef.current?.selectActivity("conversations");
              }}
              studio={
                studioView && studios.view !== undefined
                  ? (studios.loaded[studios.view.studio]?.info.name ??
                    studios.view.studio)
                  : undefined
              }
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
  const board = useProjectPage();
  const closeDrawer = () => {
    if (shell.narrow) shell.close("secondary");
  };
  switch (activity) {
    case "machines":
      return (
        <MachinesPanel
          status={conversation.status}
          onShowBrowsers={() => shell.openPreferences("advanced")}
        />
      );
    case "conversations":
      if (
        conversation.workspace !== undefined &&
        conversation.selected === conversation.workspace.coordinator &&
        board === undefined
      )
        return (
          <AthenaList
            workspace={conversation.workspace}
            busy={conversation.live.busy}
          />
        );
      return (
        <ConversationsPanel
          machineName={LOCAL_MACHINE.name}
          workspace={conversation.workspace}
          selectedId={conversation.selected}
          showing={shell.preferencesTab === undefined && board === undefined}
          onSelect={(id) => {
            closeProjectPage();
            conversation.select(id);
            shell.closePreferences();
            closeDrawer();
          }}
          onNew={(sectionId) => {
            closeProjectPage();
            conversation.startDraft(sectionId);
            shell.closePreferences();
            closeDrawer();
          }}
        />
      );
    case "inbox":
      return <InboxList workspace={conversation.workspace} />;
    case "activity":
      return <ActivityList workspace={conversation.workspace} />;
    case "studios":
      return <StudiosList />;
    case "schedules":
    case "home":
    case "usage":
      return undefined;
    case "gallery":
      return <GalleryNav onChoose={closeDrawer} />;
    case "preferences":
      return (
        <PreferencesNav
          coordinator={conversation.workspace?.profile}
          tab={tab}
          projects={conversation.workspace?.projects ?? []}
          onTab={(next) => {
            closeProjectSettings();
            shell.openPreferences(next);
            closeDrawer();
          }}
          onProject={(id) => {
            openProjectSettings(id);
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
  const projectId = useProjectSettingsTarget();
  if (projectId !== undefined)
    return (
      <ProjectSettings
        projectId={projectId}
        workspace={conversation.workspace}
        providers={conversation.providers}
        onNew={(sectionId) => {
          closeProjectSettings();
          shell.closePreferences();
          closeProjectPage();
          conversation.startDraft(sectionId);
        }}
      />
    );
  return (
    <PreferencesPage
      tab={tab}
      onTab={(next) => {
        closeProjectSettings();
        shell.openPreferences(next);
      }}
      onClose={shell.closePreferences}
      providers={conversation.providers}
      status={conversation.status}
      coordinator={conversation.workspace?.profile}
      workspace={conversation.workspace}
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

/** What the setup sidebar shows: the open conversation, or the tools a new one will start with. */
function setupTarget(conversation: Conversation): SetupTarget {
  const workspace = conversation.workspace;
  const id = conversation.conversationId;
  if (id !== undefined)
    return {
      kind: "conversation",
      id,
      busy:
        workspace?.conversations.find((item) => item.id === id)?.busy ?? false,
    };
  const section = workspace?.sections.find(
    (item) => item.id === conversation.draftSection,
  );
  return {
    kind: "draft",
    project: workspace?.projects.find((item) => item.id === section?.projectId),
  };
}

/** The model control for one conversation, or for the defaults of a new one when `id` is undefined. */
/** Where a new terminal starts: the open conversation's worker checkout or project folder, else home. */
function terminalFolder(
  workspace: Workspace | undefined,
  id: number | undefined,
): string | undefined {
  const info = workspace?.conversations.find((item) => item.id === id);
  if (info?.checkout !== undefined) return info.checkout.path;
  return placeOf(workspace, id).project?.folders[0];
}

/** Whether a conversation shows beside `shown`. */
function sideOpen(tabs: Tabs, shown: number | undefined): boolean {
  return tabs.side !== undefined && tabs.side !== shown;
}

/**
 * The main conversation under its tabs, with a second conversation beside it when one is open to the side (not on a
 * narrow window). Opening a conversation adds its tab.
 */
function TabbedMain({
  conversation,
  children,
}: {
  conversation: Conversation;
  children: ReactNode;
}) {
  const shell = useShell();
  const tabs = useTabs();
  const shown = conversation.selected;
  const previous = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (shown === undefined) return;
    addTab(shown, previous.current);
    previous.current = shown;
  }, [shown]);
  const workspace = conversation.workspace;
  useEffect(() => {
    if (workspace === undefined) return;
    const ids = new Set(workspace.conversations.map((item) => item.id));
    keepTabs((id) => ids.has(id));
  }, [workspace]);
  const select = conversation.select;
  const startDraft = conversation.startDraft;
  const commands = useMemo<Command[]>(
    () => [
      {
        id: "view.nextTab",
        title: "Show the next tab",
        category: "View",
        keys: [{ key: "Mod+Alt+ArrowRight" }],
        worksWhileTyping: true,
        run: () => {
          const next = neighbour(previous.current, 1);
          if (next !== undefined) select(next);
        },
      },
      {
        id: "view.previousTab",
        title: "Show the previous tab",
        category: "View",
        keys: [{ key: "Mod+Alt+ArrowLeft" }],
        worksWhileTyping: true,
        run: () => {
          const next = neighbour(previous.current, -1);
          if (next !== undefined) select(next);
        },
      },
      {
        id: "view.closeTab",
        title: "Close this tab",
        category: "View",
        keys: [{ key: "Mod+Alt+W" }],
        worksWhileTyping: true,
        run: () => {
          const current = previous.current;
          if (current === undefined) return;
          const next = closeTab(current);
          if (next === undefined) startDraft(undefined);
          else select(next);
        },
      },
      {
        id: "view.toggleSidePane",
        keywords: "split pane two conversations side by side",
        title: "Open a tab to the side, or close the side pane",
        category: "View",
        keys: [{ key: "Mod+\\" }],
        worksWhileTyping: true,
        run: () => {
          const now = currentTabs();
          openSide(
            now.side !== undefined
              ? undefined
              : now.open.find((id) => id !== previous.current),
          );
        },
      },
    ],
    [select, startDraft],
  );
  useRegisterCommands(commands);
  const side = sideOpen(tabs, shown) && !shell.narrow ? tabs.side : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TabStrip
        workspace={workspace}
        shown={shown}
        onShow={select}
        onNothingLeft={() => startDraft(undefined)}
      />
      {side === undefined ? (
        <div className="min-h-0 flex-1">{children}</div>
      ) : (
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
        >
          <ResizablePanel id="main" minSize="320px">
            <div className="flex h-full min-w-0 flex-col">{children}</div>
          </ResizablePanel>
          <ResizableHandle className="w-px bg-border/50" />
          <ResizablePanel id="side" minSize="320px">
            <SidePane
              key={side}
              id={side}
              onMakeMain={(id) => {
                openSide(shown);
                select(id);
              }}
              composerControls={(other) => (
                <ComposerControls conversation={other} id={side} />
              )}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  );
}

function ComposerControls({
  conversation,
  id,
}: {
  conversation: Pick<Conversation, "workspace" | "providers">;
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

/** Opens Preferences when a project's settings page is asked for, and a command for the current project's. */
/**
 * Loads the studios' screens once, and opens a studio's screen in the main area with a conversation of its project
 * beside it: the one open if it is in that project, else the project's latest, else a new one there.
 */
function StudiosHost({ conversation }: { conversation: Conversation }) {
  const shell = useShell();
  const latest = useRef(conversation);
  latest.current = conversation;
  // Read the studios once: the shell changes on most renders, and reading again on each one made a loop (a new list
  // re-renders the app, which made a new shell).
  useEffect(() => void refreshStudios(), []);
  useEffect(() => {
    setStudioNavigator(
      (view) => {
        shell.closePreferences();
        shell.selectActivity("studios");
        const current = latest.current;
        const workspace = current.workspace;
        const project = workspace?.projects.find(
          (item) => item.studio === view.studio,
        );
        if (workspace === undefined || project === undefined) return;
        if (placeOf(workspace, current.selected).project?.id === project.id)
          return;
        const sections = new Set(
          workspace.sections
            .filter((item) => item.projectId === project.id)
            .map((item) => item.id),
        );
        const last = workspace.conversations
          .filter(
            (item) =>
              item.archived !== true &&
              item.sectionId !== undefined &&
              sections.has(item.sectionId),
          )
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (last !== undefined) current.select(last.id);
        else current.startDraft([...sections][0]);
      },
      (id) => latest.current.select(id),
    );
  }, [shell]);
  return null;
}

function ProjectSettingsHost({ conversation }: { conversation: Conversation }) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const projectId = useProjectSettingsTarget();
  const asked = useProjectSettingsAsked();
  const inPreferences = shell.preferencesTab !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new ask for a project's settings opens Preferences
  useEffect(() => {
    if (projectId !== undefined && !inPreferences) shell.openPreferences();
  }, [asked]);
  // A project page newly opened in the main area takes the place of Preferences. This lives here, not in the side
  // list, which mounts afresh with each view and would close Preferences opened over a project page.
  const board = useProjectPage();
  useEffect(() => {
    if (board !== undefined) shellRef.current.closePreferences();
  }, [board]);
  // Leaving Preferences closes the project's page too.
  useEffect(() => {
    if (!inPreferences) closeProjectSettings();
  }, [inPreferences]);
  const current = placeOf(
    conversation.workspace,
    conversation.conversationId,
  ).project;
  const projects = conversation.workspace?.projects;
  const commands = useMemo<Command[]>(
    () => [
      // The project's saved commands, each run in a terminal of its own.
      ...(current?.commands ?? []).map(
        (item): Command => ({
          id: `project.run.${item.name}`,
          title: `Run ${item.name}`,
          category: "Terminal",
          keywords: item.command,
          run: () =>
            runInTerminal({
              command: item.command,
              title: item.name,
              cwd: current?.folders[0],
            }),
        }),
      ),
      ...(current === undefined
        ? []
        : [
            {
              id: "project.settings",
              title: `${current.name} settings`,
              category: "Project",
              slash: ["/project"],
              run: () => openProjectSettings(current.id),
            },
          ]),
      // Every setting and page by name, from the palette too.
      ...searchEntries(projects ?? []).map(
        (entry): Command => ({
          id: `find.${entry.id}`,
          title: entry.title,
          category: entry.project === undefined ? "Preferences" : "Project",
          keywords: `${entry.where} ${entry.words}`,
          run: () => {
            if (entry.project !== undefined)
              return openProjectSettings(entry.project);
            closeProjectSettings();
            shellRef.current?.openPreferences(entry.tab);
            if (entry.setting !== undefined) revealSetting(entry.setting);
          },
        }),
      ),
    ],
    [current, projects],
  );
  useRegisterCommands(commands);
  return null;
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
  const preferences = usePreferences();
  const state = settingOf(conversation.providers, info);
  quickPickChoices.current = (kind) =>
    quickPickItems(
      kind,
      state,
      (preferences.value("models.enabled") as string[]) ?? [],
      info?.id,
    );
  return (
    <QuickPicks
      open={pick}
      onClose={onClose}
      state={state}
      conversation={info?.id}
    />
  );
}

/** Keeps a ref to the shell, for callbacks the app makes outside the shell's context. */
function ShellRef({ target }: { target: { current: Shell | undefined } }) {
  target.current = useShell();
  return null;
}

/** What is on screen behind Athena's floating panel, in a few words. */
function seesText(
  shell: Shell,
  workspace: Workspace | undefined,
  conversation: Conversation,
  board: ReturnType<typeof useProjectPage>,
  studios: ReturnType<typeof useStudios>,
): string {
  const PAGES: Partial<Record<Activity, string>> = {
    home: "Home",
    inbox: "the Inbox",
    activity: "Activity",
    usage: "Usage",
    schedules: "Schedules",
    gallery: "the component gallery",
  };
  if (shell.preferencesTab !== undefined) return "Preferences";
  const page = PAGES[shell.activity];
  if (page !== undefined) return page;
  if (shell.activity === "studios")
    return studios.view === undefined
      ? "the studios"
      : (studios.loaded[studios.view.studio]?.info.name ?? "a studio");
  if (board !== undefined)
    return `${workspace?.projects.find((item) => item.id === board.projectId)?.name ?? "a project"}'s page`;
  const info = workspace?.conversations.find(
    (item) => item.id === conversation.conversationId,
  );
  if (info !== undefined) return `"${info.title}"`;
  return "Home";
}

/**
 * The accent of the project on screen (its project page, or the selected conversation's project) when Appearance's
 * "Use project colours as accent" is on and the project has a colour; undefined for the global accent.
 */
function projectAccent(
  values: Readonly<Record<string, unknown>> | undefined,
  workspace: Workspace | undefined,
  boardProject: string | undefined,
  selected: number | undefined,
): string | undefined {
  if (values?.["appearance.projectAccent"] === false || workspace === undefined)
    return undefined;
  let projectId = boardProject;
  if (projectId === undefined && selected !== undefined) {
    const found = workspace.conversations.find((item) => item.id === selected);
    projectId =
      found?.coordinatorOf ??
      workspace.sections.find((item) => item.id === found?.sectionId)
        ?.projectId;
  }
  const color = workspace.projects.find((item) => item.id === projectId)?.color;
  return color === undefined || color === "default" ? undefined : color;
}
