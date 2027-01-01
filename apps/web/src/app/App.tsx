// The app: the sign-in page when signed out, otherwise the window, with what each tab shows and the parts of it that
// show themselves when asked for.

import type { Workspace } from "@workstation/protocol";
import { ErrorBoundary } from "@workstation/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ConversationNews } from "@/app/news/ConversationNews.tsx";
import { DesktopNews } from "@/app/news/DesktopNews.tsx";
import { HookQuestion } from "@/app/news/HookQuestion.tsx";
import { VersionNews } from "@/app/news/NewVersion.tsx";
import { PlanNews } from "@/app/news/PlanNews.tsx";
import { SkillNews } from "@/app/news/SkillNews.tsx";
import { Toasts } from "@/app/news/Toasts.tsx";
import { StatusBar } from "@/app/status-bar/StatusBar.tsx";
import { ModelQuickPicks, quickPick } from "@/app/tab/conversation-parts.tsx";
import { RightSide } from "@/app/tab/RightSide.tsx";
import { SpaceView, useShare } from "@/app/tab/SpaceView.tsx";
import { type Conversation, useTalk } from "@/app/tab/talk.ts";
import { CommandProvider } from "@/commands/CommandProvider.tsx";
import { Box } from "@/components/Box.tsx";
import { ReportProblemDialog } from "@/components/ReportProblem.tsx";
import { StopEverythingDialog } from "@/components/StopEverything.tsx";
import { ChangeProgramDialog } from "@/features/agent/models/ChangeProgram.tsx";
import { ArtifactsPage } from "@/features/apps/artifacts/ArtifactsPage.tsx";
import { HistoryHost } from "@/features/apps/navigation/HistoryHost.tsx";
import { KeptStudios } from "@/features/apps/studios/KeptStudios.tsx";
import {
  openStudio,
  studioState,
  useStudios,
  viewOf,
} from "@/features/apps/studios/runtime.ts";
import { StudiosGallery } from "@/features/apps/studios/StudiosGallery.tsx";
import { readTerminals } from "@/features/apps/terminal/terminals.ts";
import { WidgetPlaceContext } from "@/features/apps/widgets/place.ts";
import { BranchDialog } from "@/features/conversation/chat/changes/BranchDialog.tsx";
import { ChangesDialog } from "@/features/conversation/chat/changes/ChangesDialog.tsx";
import { SavePromptDialog } from "@/features/conversation/chat/composer/SavePromptDialog.tsx";
import { TraceDialog } from "@/features/conversation/chat/steps/TraceDialog.tsx";
import { SchedulesPage } from "@/features/conversation/schedules/SchedulesPage.tsx";
import { ActivityPage } from "@/features/pages/activity/ActivityPage.tsx";
import { HomeBackdrop, HomePage } from "@/features/pages/home/HomePage.tsx";
import { InboxPage } from "@/features/pages/inbox/InboxPage.tsx";
import { useNeedsYou } from "@/features/pages/inbox/inbox-entries.ts";
import { ProjectPage } from "@/features/pages/projects/ProjectPage.tsx";
import { UsageSpace } from "@/features/pages/usage/UsageSpace.tsx";
import { SignedOut } from "@/features/settings/account/SignedOut.tsx";
import { SignInAsks } from "@/features/settings/account/SignInAsks.tsx";
import { ThemePicker } from "@/features/settings/appearance/ThemePicker.tsx";
import {
  FirstRun,
  useFirstRunDue,
} from "@/features/settings/onboarding/FirstRun.tsx";
import { GalleryPage } from "@/features/window/gallery/GalleryPage.tsx";
import { CommandPalette } from "@/features/window/palette/CommandPalette.tsx";
import { PageDialog } from "@/features/window/palette/PageDialog.tsx";
import { ShortcutSheet } from "@/features/window/palette/ShortcutSheet.tsx";
import { DEFAULT_FONT, useAppliedFonts } from "@/lib/fonts.ts";
import { appearanceFrom, setAppearance } from "@/lib/theme.ts";
import { runState } from "@/state/conversations/run-state.ts";
import {
  PreferencesProvider,
  usePreferences,
} from "@/state/settings/preferences.tsx";
import { useKeepAwake } from "@/state/window/keep-awake.ts";
import { type Activity, useShell } from "@/state/window/shell.ts";
import {
  ATHENA,
  BESIDE_PAGES,
  leftOf,
  onScreen,
  spaceIn,
  type Talk,
} from "@/state/window/tab-moves.ts";
import {
  openConversation,
  setWorkspace,
  startDraft,
  useSpace,
  useTabs,
} from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import { useReadInbox } from "@/state/workspace/inbox.ts";
import { useProjectLogos } from "@/state/workspace/project-logos.ts";
import { placeOf, workspaceApi } from "@/state/workspace/workspace.ts";
import { AppCommands } from "./commands.ts";
import { ProjectSettingsHost, StudiosHost } from "./hosts.tsx";
import { hasList, ListColumn } from "./ListColumn.tsx";
import { Preferences } from "./Preferences.tsx";
import { Rail } from "./Rail.tsx";
import { ShellLayout } from "./shell.tsx";
import { TabRow } from "./TabRow.tsx";
import { WindowCommands } from "./window-commands.ts";

export default function App() {
  const place = useSpace();
  // A page needs no conversation: the last one stays, so that it is there when the person comes back.
  const last = useRef<{ key: string; talk: Talk | undefined }>(undefined);
  if (place !== undefined)
    last.current = { key: place.key, talk: leftOf(place.space) };
  const conversation = useTalk(last.current?.talk, last.current?.key);
  const { workspace } = conversation;
  useEffect(() => {
    if (workspace !== undefined) setWorkspace(workspace);
  }, [workspace]);
  // A project's Lead is made the first time its tab is open.
  const wanted =
    workspace !== undefined &&
    place !== undefined &&
    place.key !== ATHENA &&
    workspace.projects.some(
      (item) => item.id === place.key && item.coordinator === undefined,
    )
      ? place.key
      : undefined;
  useEffect(() => {
    if (wanted !== undefined) void workspaceApi.openProjectCoordinator(wanted);
  }, [wanted]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<number>).detail;
      if (typeof id === "number" && Number.isInteger(id) && id > 0)
        openConversation(id);
    };
    window.addEventListener("workstation:open-conversation", onOpen);
    return () =>
      window.removeEventListener("workstation:open-conversation", onOpen);
  }, []);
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
  useAppliedFonts(
    String(values?.["appearance.uiFont"] ?? DEFAULT_FONT.ui),
    String(values?.["appearance.codeFont"] ?? DEFAULT_FONT.code),
  );
  const [themePicker, setThemePicker] = useState(false);
  const openThemePicker = useCallback(() => setThemePicker(true), []);
  const { workspace } = conversation;
  const place = useSpace();
  useKeepAwake(workspace?.conversations);
  useProjectLogos(workspace);
  useReadInbox(
    workspace?.inbox,
    place !== undefined &&
      onScreen(place.space, false).includes(conversation.selected ?? 0)
      ? conversation.selected
      : undefined,
  );
  // Inside a project, its icon colour is the accent, unless Appearance says otherwise.
  const accentProject = projectAccent(values, workspace, place?.key);
  useEffect(
    () =>
      setAppearance({
        ...appearanceFrom(values),
        ...(accentProject === undefined ? {} : { accent: accentProject }),
      }),
    [values, accentProject],
  );
  useEffect(() => void readTerminals(), []);
  const studios = useStudios();
  const needsYouCount = useNeedsYou(workspace).length;
  // Not until Core's preferences and the workspace arrive, so a set-up owner never sees it flash.
  const firstRunDue = useFirstRunDue(
    conversation.preferences !== undefined && workspace !== undefined,
  );
  const widgetPlace = useMemo(() => ({ workspace }), [workspace]);
  // Of two conversations side by side, the right one draws its own while it is the one in use.
  const right = usedSide.use() === "right" && place?.space.right === true;
  return (
    <CommandProvider userRules={preferences.preferences?.keybindings}>
      <WidgetPlaceContext.Provider value={widgetPlace}>
        <KeptStudios />
        <ShellLayout
          rail={<Rail needsYou={needsYouCount} />}
          tabs={<TabRow workspace={workspace} />}
          list={(activity, tab) =>
            hasList(activity) ? (
              <ErrorBoundary where="list" key={activity}>
                <ListColumn
                  activity={activity}
                  tab={tab}
                  conversation={conversation}
                />
              </ErrorBoundary>
            ) : undefined
          }
          main={(activity, tab) => (
            <Main activity={activity} conversation={conversation}>
              {activity === "home" ? (
                <HomePage
                  workspace={workspace}
                  providers={conversation.providers}
                  onOpen={openConversation}
                />
              ) : activity === "inbox" ? (
                <InboxPage workspace={workspace} onOpen={openConversation} />
              ) : activity === "activity" ? (
                <ActivityPage workspace={workspace} onOpen={openConversation} />
              ) : activity === "usage" ? (
                <UsageSpace onOpen={openConversation} />
              ) : activity === "artifacts" ? (
                <ArtifactsPage
                  workspace={workspace}
                  onOpen={openConversation}
                />
              ) : activity === "gallery" ? (
                <GalleryPage />
              ) : activity === "schedules" ? (
                <SchedulesPage workspace={workspace} />
              ) : activity === "studios" ? (
                <StudiosGallery />
              ) : (
                <Preferences tab={tab} conversation={conversation} />
              )}
            </Main>
          )}
          statusBar={
            <>
              <AppCommands
                onSelectTheme={openThemePicker}
                onQuickPick={quickPick.set}
              />
              {right ? null : <ModelQuickPicks conversation={conversation} />}
              <ProjectSettingsHost conversation={conversation} />
              <HistoryHost workspace={workspace} />
              <StudiosHost workspace={workspace} />
              <WindowCommands workspace={workspace} />
              <ConversationNews workspace={workspace} />
              <DesktopNews />
              <VersionNews />
              <PlanNews news={workspace?.planNews} />
              <SkillNews />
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
                  projects={workspace.projects}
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
                onThread={openConversation}
                onStudio={(id) => openStudio(viewOf(id))}
              />
              <ShortcutSheet />
              <StopEverythingDialog />
              <ChangeProgramDialog />
              <ReportProblemDialog />
              <ThemePicker open={themePicker} onOpenChange={setThemePicker} />
              <StatusBar
                status={conversation.status}
                workspace={workspace}
                onOpen={openConversation}
              />
            </>
          }
        />
      </WidgetPlaceContext.Provider>
    </CommandProvider>
  );
}

/** What the tab in view shows: a project's or Athena's conversations, a project's own page, or a page of the app. */
function Main({
  activity,
  conversation,
  children,
}: {
  activity: Activity;
  conversation: Conversation;
  /** The page, when the tab shows one. */
  children: ReactNode;
}) {
  const place = useSpace();
  const board = place?.space.page;
  if (place === undefined)
    return (
      <PageBox backdrop={activity === "home" ? <HomeBackdrop /> : null}>
        <ErrorBoundary where="main" key={activity}>
          {children}
        </ErrorBoundary>
      </PageBox>
    );
  if (board !== undefined)
    return (
      <Box className="h-full">
        <ErrorBoundary where="main" key={`project:${place.key}`}>
          <ProjectPage
            workspace={conversation.workspace}
            projectId={place.key}
            tab={board}
            onOpen={openConversation}
            onNew={startDraft}
          />
        </ErrorBoundary>
      </Box>
    );
  return (
    <ErrorBoundary where="main" key="conversation">
      <SpaceView
        conversation={conversation}
        spaceKey={place.key}
        space={place.space}
      />
    </ErrorBoundary>
  );
}

/** A page of the app, with a terminal beside it when one was opened there, such as to sign in to an account. */
function PageBox({
  backdrop,
  children,
}: {
  backdrop: ReactNode;
  children: ReactNode;
}) {
  const { narrow } = useShell();
  const space = spaceIn(useTabs(), BESIDE_PAGES);
  const row = useRef<HTMLDivElement>(null);
  const { share, sash } = useShare("right", "Width of the page", row);
  const right = space.right && space.items.length > 0;
  return (
    <Box className="h-full">
      <div className="absolute inset-0">{backdrop}</div>
      <div ref={row} className="relative flex h-full min-w-0">
        <div
          className={right && !narrow ? "min-w-0 shrink-0" : "min-w-0 flex-1"}
          style={right && !narrow ? { width: `${share}%` } : undefined}
          inert={right && narrow}
        >
          {children}
        </div>
        {right && !narrow ? sash : null}
        {right ? (
          <div
            className={
              narrow
                ? "absolute inset-0 z-20 bg-background"
                : "min-w-0 flex-1 bg-background"
            }
          >
            <RightSide
              conversation={undefined}
              spaceKey={BESIDE_PAGES}
              space={space}
              covers={narrow}
            />
          </div>
        ) : null}
      </div>
    </Box>
  );
}

/** The accent of the project in view when Appearance's "Use project colours as accent" is on and it has a colour. */
function projectAccent(
  values: Readonly<Record<string, unknown>> | undefined,
  workspace: Workspace | undefined,
  key: string | undefined,
): string | undefined {
  if (values?.["appearance.projectAccent"] === false) return undefined;
  const color = workspace?.projects.find((item) => item.id === key)?.color;
  return color === undefined || color === "default" ? undefined : color;
}
