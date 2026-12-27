// The app: the sign-in page when signed out, otherwise the shell with its sidebars, the conversation or
// Preferences in the middle, and the status bar.

import type { Workspace } from "@workstation/protocol";
import { ErrorBoundary } from "@workstation/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandProvider } from "@/commands/CommandProvider.tsx";
import { HookQuestion } from "@/components/HookQuestion.tsx";
import { StopEverythingDialog } from "@/components/StopEverything.tsx";
import { Toasts } from "@/components/Toasts.tsx";
import { SignedOut } from "@/features/account/SignedOut.tsx";
import { SignInAsks } from "@/features/account/SignInAsks.tsx";
import { ActivityPage } from "@/features/activity/ActivityPage.tsx";
import { ThemePicker } from "@/features/appearance/ThemePicker.tsx";
import { ArtifactsPage } from "@/features/artifacts/ArtifactsPage.tsx";
import { WholeArtifact } from "@/features/artifacts/WholeArtifact.tsx";
import { BranchDialog } from "@/features/chat/BranchDialog.tsx";
import { ChangesDialog } from "@/features/chat/ChangesDialog.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { SavePromptDialog } from "@/features/chat/SavePromptDialog.tsx";
import { StartContext } from "@/features/chat/StartContext.tsx";
import { TraceDialog } from "@/features/chat/TraceDialog.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { GalleryPage } from "@/features/gallery/GalleryPage.tsx";
import { HomeBackdrop, HomePage } from "@/features/home/HomePage.tsx";
import { InboxPage } from "@/features/inbox/InboxPage.tsx";
import { useNeedsYou } from "@/features/inbox/inbox-entries.ts";
import type { QuickPick } from "@/features/models/QuickPicks.tsx";
import { HistoryHost } from "@/features/navigation/HistoryHost.tsx";
import { FirstRun, useFirstRunDue } from "@/features/onboarding/FirstRun.tsx";
import { CommandPalette } from "@/features/palette/CommandPalette.tsx";
import { PageDialog } from "@/features/palette/PageDialog.tsx";
import { ShortcutSheet } from "@/features/palette/ShortcutSheet.tsx";
import { Toolbox } from "@/features/panel/Toolbox.tsx";
import { ProjectPage } from "@/features/projects/ProjectPage.tsx";
import { SchedulesPage } from "@/features/schedules/SchedulesPage.tsx";
import { KeptStudios } from "@/features/studios/KeptStudios.tsx";
import {
  openStudio,
  screensToCome,
  studioState,
  useStudios,
} from "@/features/studios/runtime.ts";
import { StudioMain } from "@/features/studios/StudioMain.tsx";
import { StudiosGallery } from "@/features/studios/StudiosGallery.tsx";
import { WithTerminal } from "@/features/terminal/WithTerminal.tsx";
import { UsageSpace } from "@/features/usage/UsageSpace.tsx";
import { WidgetPlaceContext } from "@/features/widgets/place.ts";
import { DEFAULT_FONT, useAppliedFonts } from "@/lib/fonts.ts";
import { appearanceFrom, setAppearance } from "@/lib/theme.ts";
import { useReadInbox } from "@/state/inbox.ts";
import { useKeepAwake } from "@/state/keep-awake.ts";
import { PreferencesProvider, usePreferences } from "@/state/preferences.tsx";
import { closeProjectPage, useProjectPage } from "@/state/project-page.ts";
import { runState } from "@/state/run-state.ts";
import { type Shell, useShell } from "@/state/shell.ts";
import { openSide, sideNow, useSide } from "@/state/side.ts";
import { placeOf, storedSelection, storeSelection } from "@/state/workspace.ts";
import { ConversationNews } from "./ConversationNews.tsx";
import { AppCommands } from "./commands.ts";
import type { CoordinatorControl } from "./coordinator-control.ts";
import { DesktopNews } from "./DesktopNews.tsx";
import { ProjectSettingsHost, StudiosHost } from "./hosts.tsx";
import { VersionNews } from "./NewVersion.tsx";
import { PlanNews } from "./PlanNews.tsx";
import { Preferences } from "./Preferences.tsx";
import { Rail } from "./Rail.tsx";
import { Secondary, setupTarget } from "./Secondary.tsx";
import {
  ComposerControls,
  DraftTitle,
  ModelQuickPicks,
  SplitView,
  terminalFolder,
} from "./SplitView.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { StudioStage } from "./StudioStage.tsx";
import { ShellLayout } from "./shell.tsx";
import { WindowCommands } from "./window-commands.ts";

export type Conversation = ReturnType<typeof useConversation> & {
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
  const side = useSide();
  // Opening a conversation from anywhere (a card, the palette) leaves the board.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of conversation is the reason
  useEffect(() => closeProjectPage(), [conversation.selected]);
  /** Shows the conversation area, leaving a page (Preferences, a project's page, another area) that hides it. */
  const showConversations = (shell: Shell) => {
    closeProjectPage();
    shell.closePreferences();
    if (shell.activity !== "conversations")
      shell.selectActivity("conversations");
  };
  /** Opens a thread from a page that lists some, such as the Inbox, Activity or Usage. */
  const openThread = (id: number) => {
    closeProjectPage();
    conversation.select(id);
    shellRef.current?.selectActivity("conversations");
  };
  // Athena is a conversation like any other, pinned at the top of the Projects list.
  const coordinator: CoordinatorControl = {
    open: (shell) => {
      if (workspace === undefined) return;
      showConversations(shell);
      conversation.select(workspace.coordinator);
    },
    openSide: (shell) => {
      if (workspace === undefined) return;
      if (sideNow() === workspace.coordinator) {
        openSide(undefined);
        return;
      }
      const main = conversation.selected;
      // Nothing to sit beside (a new conversation, or she is the one on screen): she opens in the main pane.
      if (main === undefined || main === workspace.coordinator) {
        coordinator.open(shell);
        return;
      }
      showConversations(shell);
      openSide(workspace.coordinator);
    },
  };
  const toolbox = (
    <Toolbox
      conversation={conversation}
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
                if ("id" in result) conversation.selectStarted(result.id);
              });
            }
      }
    />
  );
  /** The conversation; in a studio's panel, which says itself who it is with, without its title row. */
  const chat = (header: boolean) => (
    <Chat
      conversation={conversation}
      header={header}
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
  );
  const studioView =
    studios.view !== undefined &&
    (studios.loaded[studios.view.studio] !== undefined ||
      screensToCome(
        studios.list?.studios.find((item) => item.id === studios.view?.studio),
        undefined,
      ));
  const [studioChat, setStudioChatState] = useState(
    () => localStorage.getItem("workstation.studio.chat") === "true",
  );
  const setStudioChat = useCallback((open: boolean) => {
    setStudioChatState(open);
    localStorage.setItem("workstation.studio.chat", String(open));
  }, []);
  const showStudioChat = useCallback(
    () => setStudioChat(true),
    [setStudioChat],
  );
  /** The studio an agent showed, whose chat stays with that agent. */
  const studioStays = useRef<string | undefined>(undefined);
  const needsYouCount = useNeedsYou(workspace).length;
  // Not until Core's preferences and the workspace arrive, so a set-up owner never sees it flash.
  const firstRunDue = useFirstRunDue(
    conversation.preferences !== undefined && workspace !== undefined,
  );
  const widgetPlace = useMemo(() => ({ workspace }), [workspace]);
  /** The shell, for callbacks made outside it (Home's composer, Inbox and Activity). */
  const shellRef = useRef<Shell | undefined>(undefined);
  return (
    <CommandProvider userRules={preferences.preferences?.keybindings}>
      <WidgetPlaceContext.Provider value={widgetPlace}>
        <KeptStudios />
        <ShellLayout
          primary={<Rail needsYou={needsYouCount} />}
          backdrop={(activity, tab) =>
            activity === "home" && tab === undefined ? (
              <HomeBackdrop />
            ) : undefined
          }
          // Home, Schedules, Usage, Studios and Artifacts are pages of their own; every other area has its list in the side column.
          secondary={(activity, tab) =>
            activity === "schedules" ||
            activity === "home" ||
            activity === "usage" ||
            activity === "studios" ||
            activity === "artifacts" ? undefined : (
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
                placeOf(workspace, conversation.selected).project?.commands ??
                []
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
                  activity === "usage" ||
                  activity === "artifacts"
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
                    providers={conversation.providers}
                    onOpen={(id) => {
                      closeProjectPage();
                      conversation.select(id);
                    }}
                  />
                ) : activity === "inbox" && tab === undefined ? (
                  <InboxPage workspace={workspace} onOpen={openThread} />
                ) : activity === "activity" && tab === undefined ? (
                  <ActivityPage workspace={workspace} onOpen={openThread} />
                ) : activity === "usage" && tab === undefined ? (
                  <UsageSpace onOpen={openThread} />
                ) : activity === "artifacts" && tab === undefined ? (
                  <ArtifactsPage workspace={workspace} onOpen={openThread} />
                ) : activity === "gallery" ? (
                  <GalleryPage />
                ) : activity === "schedules" ? (
                  <SchedulesPage workspace={workspace} />
                ) : activity === "studios" &&
                  tab === undefined &&
                  studioView &&
                  studios.view !== undefined ? (
                  <StudioStage
                    conversation={conversation}
                    studio={studios.view.studio}
                    name={
                      studios.loaded[studios.view.studio]?.info.name ??
                      studios.view.studio
                    }
                    stays={studioStays}
                    open={studioChat}
                    onOpenChange={setStudioChat}
                    chat={chat(false)}
                  >
                    <StudioMain />
                  </StudioStage>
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
                  <SplitView conversation={conversation} toolbox={toolbox}>
                    {chat(true)}
                  </SplitView>
                ) : (
                  <Preferences tab={tab} conversation={conversation} />
                )}
              </ErrorBoundary>
            </WithTerminal>
          )}
          hideRight={
            conversation.conversationId === undefined ||
            board !== undefined ||
            studioView ||
            // In a split, each pane has its toolbox inside it.
            (side !== undefined && side !== conversation.selected)
          }
          right={<ErrorBoundary where="sidebar">{toolbox}</ErrorBoundary>}
          statusBar={
            <>
              <AppCommands
                onSelectTheme={openThemePicker}
                onQuickPick={setQuickPick}
                onOpenCoordinator={coordinator.open}
                onOpenCoordinatorSide={coordinator.openSide}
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
              <StudiosHost
                conversation={conversation}
                onShowChat={showStudioChat}
                stays={studioStays}
              />
              <WholeArtifact workspace={workspace} />
              <WindowCommands conversation={conversation} />
              <ConversationNews
                workspace={workspace}
                main={board === undefined ? conversation.selected : undefined}
                side={board === undefined ? side : undefined}
                studioChat={studioView && studioChat}
                onOpen={openThread}
              />
              <DesktopNews />
              <VersionNews />
              <PlanNews news={workspace?.planNews} />
              <Toasts />
              <SignInAsks />
              <HookQuestion />
              <TraceDialog />
              <ChangesDialog />
              <BranchDialog />
              <SavePromptDialog />
              <PageDialog />
              {firstRunDue && workspace !== undefined ? (
                <FirstRun
                  profile={workspace.profile}
                  nickname={workspace.personalization?.nickname}
                  providers={conversation.providers}
                />
              ) : null}
              <CommandPalette
                threads={(workspace?.conversations ?? [])
                  .filter(
                    (item) =>
                      item.archived !== true &&
                      item.coordinatorOf === undefined,
                  )
                  .map((item) => ({
                    id: item.id,
                    title: item.title,
                    where:
                      placeOf(workspace, item.id).project?.name ?? "No project",
                    state: runState(item, false).kind,
                  }))}
                studios={(studios.list?.studios ?? []).map((item) => ({
                  id: item.id,
                  name: item.name,
                  state: studioState(item),
                }))}
                onThread={openThread}
                onStudio={(id) => {
                  const screen = studios.loaded[id]?.added.screens[0];
                  shellRef.current?.selectActivity("studios");
                  if (screen !== undefined)
                    openStudio({ studio: id, screen: screen.id, params: {} });
                }}
              />
              <ShortcutSheet />
              <StopEverythingDialog />
              <ThemePicker open={themePicker} onOpenChange={setThemePicker} />
              <ShellRef target={shellRef} />
              <StatusBar
                status={conversation.status}
                workspace={workspace}
                onOpen={openThread}
                studio={studioView ? studios.view : undefined}
              />
            </>
          }
        />
      </WidgetPlaceContext.Provider>
    </CommandProvider>
  );
}

/** Keeps a ref to the shell, for callbacks the app makes outside the shell's context. */
function ShellRef({ target }: { target: { current: Shell | undefined } }) {
  target.current = useShell();
  return null;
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
