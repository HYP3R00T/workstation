// A studio on screen: it has everything between the rail and the status bar. A pill over it takes a message, and the
// whole chat opens as a panel on its left on demand. Both are the same conversation: the coordinator of the studio's
// project, or Athena, as the panel's menu says.
import type { Workspace } from "@workstation/protocol";
import {
  IconButton,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workstation/ui";
import { XIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { handOverFiles } from "@/features/chat/use-attached.ts";
import { PointButton } from "@/features/studios/PointButton.tsx";
import { handOverText } from "@/state/prefill.ts";
import { useShell } from "@/state/shell.ts";
import { typedNow } from "@/state/typed.ts";
import { placeOf, workspaceApi } from "@/state/workspace.ts";
import type { Conversation } from "./App.tsx";
import { StudioPill } from "./StudioPill.tsx";

const CHAT = "chat";
const STUDIO = "studio";

type Talk = { id: number; name: string };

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

/** Who the person can talk to beside a studio: its coordinator, Athena, and the thread that showed it. */
function talks(
  workspace: Workspace | undefined,
  name: string,
  lead: number | undefined,
  selected: number | undefined,
): Talk[] {
  if (workspace === undefined) return [];
  const other = placeOf(workspace, selected).conversation;
  return [
    ...(lead === undefined ? [] : [{ id: lead, name: `${name} coordinator` }]),
    { id: workspace.coordinator, name: workspace.profile.name },
    ...(other === undefined ||
    other.id === lead ||
    other.id === workspace.coordinator
      ? []
      : [{ id: other.id, name: other.title }]),
  ];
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
  const everyone = talks(
    conversation.workspace,
    name,
    lead,
    conversation.selected,
  );
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "workstation.studio.split.v1",
    storage: localStorage,
    panelIds: open && !narrow ? [CHAT, STUDIO] : [STUDIO],
  });
  /** Back to the pill, with what was typed. */
  const close = () => {
    handOverText(typedNow());
    handOverFiles();
    onOpenChange(false);
  };
  const panel = (
    <aside
      aria-label="Chat"
      className="flex h-full min-h-0 flex-col bg-sidebar"
    >
      <div className="flex shrink-0 items-center gap-1 p-2">
        <Select
          value={conversation.selected ?? null}
          onValueChange={(id) => id !== null && conversation.select(id)}
          items={everyone.map((item) => ({ value: item.id, label: item.name }))}
        >
          <SelectTrigger
            aria-label="Who you talk to"
            className="min-w-0 flex-1 border-0 font-medium"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {everyone.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <PointButton />
        <IconButton label="Close the chat" onClick={close}>
          <XIcon />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1">{ready ? chat : null}</div>
    </aside>
  );
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      // The studio's frame would take the pointer while the edge between them is dragged over it.
      className="min-h-0 flex-1 has-[[data-separator=active]]:[&_iframe]:pointer-events-none"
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
              name={
                everyone.find((item) => item.id === conversation.selected)
                  ?.name ?? name
              }
              onOpenChat={() => onOpenChange(true)}
            />
          )}
          {open && narrow ? (
            <div className="absolute inset-0 z-20">{panel}</div>
          ) : null}
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
