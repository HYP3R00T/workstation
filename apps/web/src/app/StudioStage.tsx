// A studio on screen: it has everything between the rail and the status bar. A pill over it takes a message, and the
// whole chat opens as a panel on its left on demand. Both are the same conversation: the coordinator of the studio's
// project, or whom the panel's menu names (TalkMenu.tsx).
import {
  cn,
  IconButton,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import { XIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { UsesButton } from "@/components/UsesButton.tsx";
import { ArtifactPanel } from "@/features/artifacts/ArtifactPanel.tsx";
import { ActivityPanel } from "@/features/chat/ActivityPanel.tsx";
import { PointButton } from "@/features/studios/PointButton.tsx";
import { trails } from "@/features/studios/trails.ts";
import { UsesPanel } from "@/features/uses/UsesPanel.tsx";
import { useShell } from "@/state/shell.ts";
import { showAnswer } from "@/state/shown-answer.ts";
import {
  PaneContext,
  type PaneValue,
  type ToolboxView,
} from "@/state/toolbox.ts";
import { workspaceApi } from "@/state/workspace.ts";
import type { Conversation } from "./App.tsx";
import { useStudioReload } from "./ReloadStudio.tsx";
import { StudioPill } from "./StudioPill.tsx";
import { TalkMenu } from "./TalkMenu.tsx";
import { talkName, talksOf } from "./talks.ts";

const CHAT = "chat";
const STUDIO = "studio";

/**
 * Puts the coordinator of the studio's project in the chat when the studio opens, unless an agent showed the studio and
 * its own conversation is to stay (`stays`). Answers whether the chat is the studio's now, or why it cannot be.
 */
function useStudioTalk(
  conversation: Conversation,
  studio: string,
  stays: { readonly current: string | undefined },
): { ready: boolean; lead: number | undefined; problem?: string } {
  const project = conversation.workspace?.projects.find(
    (item) => item.studio === studio,
  );
  const [found, setFound] = useState<{
    studio: string;
    lead?: number;
    problem?: string;
  }>();
  const latest = useRef(conversation);
  latest.current = conversation;
  const projectId = project?.id;
  useEffect(() => {
    if (projectId === undefined) return;
    let current = true;
    void workspaceApi.openProjectCoordinator(projectId).then((made) => {
      if (!current) return;
      if ("problem" in made) return setFound({ studio, problem: made.problem });
      if (stays.current !== studio) latest.current.selectStarted(made.id);
      setFound({ studio, lead: made.id });
    });
    return () => {
      current = false;
    };
  }, [projectId, studio, stays]);
  const here = found?.studio === studio ? found : undefined;
  return {
    ready: here?.lead !== undefined,
    lead: here?.lead,
    ...(here?.problem === undefined ? {} : { problem: here.problem }),
  };
}

export function StudioStage({
  conversation,
  studio,
  name,
  stays,
  open,
  onOpenChange,
  chat,
  children,
}: {
  conversation: Conversation;
  studio: string;
  name: string;
  stays: { readonly current: string | undefined };
  /** Whether the whole chat shows. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chat: ReactNode;
  /** The studio's screen. */
  children: ReactNode;
}) {
  const { narrow } = useShell();
  const { ready, lead, problem } = useStudioTalk(conversation, studio, stays);
  const reload = useStudioReload(studio);
  const talks = talksOf(
    conversation.workspace,
    { id: studio, name },
    lead,
    conversation.selected,
  );
  /** What shows in place of the chat: what the agent can use, or the steps of an answer. An artifact shows beside it. */
  const [view, setView] = useState<ToolboxView>();
  const uses = view === "uses";
  const steps = view === "activity";
  const pane = useMemo<PaneValue>(
    () => ({
      toolbox: {
        open: view !== undefined,
        toggle: (next = view === undefined) => {
          if (!next) setView(undefined);
        },
        view,
        // The other views have no room here.
        setView: (next) => {
          if (
            next === undefined ||
            next === "uses" ||
            next === "activity" ||
            next === "artifact"
          )
            setView(next);
        },
      },
    }),
    [view],
  );
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "workstation.studio.split.v1",
    storage: localStorage,
    panelIds: open && !narrow ? [CHAT, STUDIO] : [STUDIO],
  });
  const panel = (
    <aside
      aria-label="Chat"
      className="flex h-full min-h-0 flex-col bg-sidebar"
    >
      <div className="flex shrink-0 items-center gap-1 p-2">
        <TalkMenu
          talks={talks}
          selected={conversation.selected}
          onSelect={conversation.select}
        />
        <UsesButton
          open={uses}
          onToggle={(next) => setView(next ? "uses" : undefined)}
        />
        <PointButton />
        {reload.button}
        <IconButton label="Close the chat" onClick={() => onOpenChange(false)}>
          <XIcon />
        </IconButton>
      </div>
      {reload.problem}
      <div className="relative min-h-0 flex-1">
        {/* The chat stays as it is under it, with what is half written. */}
        <div className="h-full" inert={uses || steps}>
          <PaneContext.Provider value={pane}>
            {ready ? chat : null}
          </PaneContext.Provider>
        </div>
        {steps ? (
          <div className="absolute inset-0 z-10 bg-sidebar">
            <ActivityPanel
              conversation={conversation}
              covers
              onClose={() => setView(undefined)}
            />
          </div>
        ) : null}
        {uses && conversation.selected !== undefined ? (
          <div className="absolute inset-0 z-10 bg-sidebar">
            <UsesPanel
              key={conversation.selected}
              conversationId={conversation.selected}
              workspace={conversation.workspace}
            />
          </div>
        ) : null}
      </div>
    </aside>
  );
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      // The studio's frame would take the pointer while the edge between them is dragged over it.
      className="min-h-0 flex-1 has-[[data-separator=active]]:[&_iframe]:pointer-events-none"
      // The chat and the pill are part of being in the studio; its own frame says so itself.
      onPointerDownCapture={({ button }) => {
        if (button === 0) trails.use(studio);
      }}
      {...(defaultLayout === undefined ? {} : { defaultLayout })}
      onLayoutChanged={onLayoutChanged}
    >
      {/* The studio keeps its place among these, so opening the chat does not load its screen again. */}
      {open && !narrow ? (
        <ResizablePanel
          key={CHAT}
          id={CHAT}
          defaultSize="380px"
          minSize="300px"
          maxSize="60%"
        >
          {panel}
        </ResizablePanel>
      ) : null}
      {open && !narrow ? (
        <ResizableHandle key="handle" className="z-10 after:w-2.5" />
      ) : null}
      <ResizablePanel key={STUDIO} id={STUDIO} minSize="320px">
        <div className="relative h-full min-w-0 overflow-hidden">
          {children}
          {open ? null : (
            <StudioPill
              // Another studio or another agent is another talk.
              key={`${studio} ${conversation.selected}`}
              conversation={conversation}
              // Its stream comes a moment after it was chosen, and a message goes where the stream is.
              ready={
                ready && conversation.conversationId === conversation.selected
              }
              problem={problem}
              name={talkName(talks, conversation.selected) ?? name}
              onOpenChat={() => onOpenChange(true)}
              onOpenSteps={() => {
                if (conversation.selected !== undefined)
                  showAnswer(conversation.selected, undefined);
                setView("activity");
                onOpenChange(true);
              }}
            />
          )}
          {open && narrow ? (
            <div className="absolute inset-0 z-20">{panel}</div>
          ) : null}
          {/* In the studio's place, beside the chat; the studio stays as it is under it. */}
          {open &&
          view === "artifact" &&
          conversation.selected !== undefined ? (
            <div
              className={cn(
                "absolute inset-y-0 right-0 z-30 bg-sidebar",
                narrow ? "w-[88%] shadow-xl" : "w-full",
              )}
            >
              <PaneContext.Provider value={pane}>
                <ArtifactPanel
                  key={conversation.selected}
                  conversationId={conversation.selected}
                  inProject
                  backToToolbox={false}
                />
              </PaneContext.Provider>
            </div>
          ) : null}
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
