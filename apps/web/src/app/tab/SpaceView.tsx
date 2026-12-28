// What a project's tab shows, and Athena's: the conversation at the left with what is beside it, in one box, and next to
// that a studio in a box of its own. The edges between them can be dragged. A studio never gives up its room: what
// opens then takes the place of the chat.
import { cn, IconButton } from "@workstation/ui";
import { LayoutGridIcon, PanelRightIcon, XIcon } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import {
  type Beside,
  keepShare,
  SHARES,
  shareOf,
  within,
} from "@/app/shell-layout.ts";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { Box } from "@/components/Box.tsx";
import { Sash } from "@/components/Sash.tsx";
import { PointButton } from "@/features/apps/studios/PointButton.tsx";
import {
  openStudio,
  studiosWithScreens,
  useStudios,
  viewOf,
} from "@/features/apps/studios/runtime.ts";
import { StudioMain } from "@/features/apps/studios/StudioMain.tsx";
import { trails } from "@/features/apps/studios/trails.ts";
import { useShell } from "@/state/window/shell.ts";
import { showAnswer } from "@/state/window/shown-answer.ts";
import {
  canCloseLeft,
  closeLeft,
  put,
  type Space,
  showStudio,
} from "@/state/window/tab-moves.ts";
import { changeSpace, toggleRight } from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import { useStudioReload } from "./ReloadStudio.tsx";
import { RightSide } from "./RightSide.tsx";
import { StudioPill } from "./StudioPill.tsx";
import { TalkView } from "./TalkView.tsx";
import type { Conversation } from "./talk.ts";
import { titleOf } from "./talk-title.ts";

/** How much of a row its first part has, and the edge that changes it. */
export function useShare(
  beside: Beside,
  label: string,
  row: RefObject<HTMLElement | null>,
): { share: number; sash: ReactNode } {
  const [share, setShare] = useState(() => shareOf(beside));
  const move = (percent: number, done: boolean) => {
    const next = within(percent, SHARES[beside]);
    setShare(next);
    if (done) keepShare(beside, next);
  };
  const percentOf = (px: number) =>
    (px / (row.current?.getBoundingClientRect().width || 1)) * 100;
  return {
    share,
    sash: (
      <Sash
        label={label}
        value={share}
        gap={beside === "studio"}
        onDrag={(x, done) =>
          move(
            percentOf(x - (row.current?.getBoundingClientRect().left ?? 0)),
            done,
          )
        }
        onStep={(by) => move(share + percentOf(by), true)}
        onReset={() => move(SHARES[beside].initial, true)}
      />
    ),
  };
}

export function SpaceView({
  conversation,
  spaceKey,
  space,
}: {
  conversation: Conversation;
  spaceKey: string;
  space: Space;
}) {
  const { narrow, focus } = useShell();
  const { studio } = space;
  const row = useRef<HTMLDivElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const right = space.right && !focus;
  const covers = narrow || studio !== undefined;
  const beside = right && !covers;
  const chat = studio === undefined || space.chat;
  const studioShows = studio !== undefined && !(narrow && chat);
  const halves = useShare("right", "Width of the conversation", inside);
  const boxes = useShare("studio", "Width of the chat", row);
  const reload = useStudioReload(studio ?? "");
  return (
    <div
      ref={row}
      className="flex h-full min-w-0"
      // The chat and the pill are part of being in the studio; its own frame says so itself.
      onPointerDownCapture={({ button }) => {
        if (button === 0 && studio !== undefined) trails.use(studio);
      }}
    >
      {chat ? (
        <Box
          key="chat"
          style={studioShows ? { width: `${boxes.share}%` } : undefined}
          className={studioShows ? "shrink-0" : "flex-1"}
        >
          <div ref={inside} className="flex h-full min-w-0">
            <section
              aria-label="Conversation"
              data-side="left"
              inert={right && covers}
              onFocusCapture={() => usedSide.set("left")}
              onPointerDownCapture={() => usedSide.set("left")}
              style={beside ? { width: `${halves.share}%` } : undefined}
              className={cn("h-full min-w-0", beside ? "shrink-0" : "flex-1")}
            >
              {studio === undefined ? null : reload.problem}
              <TalkView
                conversation={conversation}
                controls={
                  <Controls
                    conversation={conversation}
                    spaceKey={spaceKey}
                    space={space}
                    reload={reload.button}
                  />
                }
              />
            </section>
            {beside ? halves.sash : null}
            {right ? (
              <div
                className={
                  covers
                    ? "absolute inset-0 z-20 bg-background"
                    : "min-w-0 flex-1"
                }
              >
                <RightSide
                  conversation={conversation}
                  spaceKey={spaceKey}
                  space={space}
                  covers={covers}
                />
              </div>
            ) : null}
          </div>
        </Box>
      ) : null}
      {chat && studioShows ? boxes.sash : null}
      {studioShows ? (
        <Box key="studio" className="flex-1">
          <StudioMain />
          {chat ? null : (
            <StudioPill
              // Another studio or another agent is another talk.
              key={`${studio} ${conversation.selected}`}
              conversation={conversation}
              // Its stream comes a moment after it was chosen, and a message goes where the stream is.
              ready={
                conversation.selected !== undefined &&
                conversation.conversationId === conversation.selected
              }
              problem={undefined}
              name={titleOf(
                conversation.workspace,
                conversation.workspace?.conversations.find(
                  ({ id }) => id === conversation.selected,
                ),
              )}
              onOpenChat={() =>
                changeSpace(spaceKey, (now) => ({ ...now, chat: true }))
              }
              onOpenSteps={() => {
                const of = conversation.selected;
                if (of !== undefined) showAnswer(of, undefined);
                changeSpace(spaceKey, (now) =>
                  put(now, { type: "activity", of }),
                );
              }}
            />
          )}
        </Box>
      ) : null}
    </div>
  );
}

/** At the right end of the conversation's title row. */
function Controls({
  conversation,
  spaceKey,
  space,
  reload,
}: {
  conversation: Conversation;
  spaceKey: string;
  space: Space;
  reload: ReactNode;
}) {
  const shell = useShell();
  const rightKey = useShortcut("view.toggleRightPanel");
  const studios = studiosWithScreens(useStudios().list).filter(
    (item) => item.enabled && item.projectId === spaceKey,
  );
  const inStudio = space.studio !== undefined;
  const talks = space.items.some(
    ({ type }) => type === "conversation" || type === "new",
  );
  const away =
    conversation.workspace !== undefined &&
    space.left !== undefined &&
    !inStudio;
  return (
    <>
      {inStudio ? (
        <>
          <PointButton />
          {reload}
        </>
      ) : null}
      {studios.map(({ id, name }) => {
        const open = space.studio === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={open}
            title={name}
            onClick={() =>
              open
                ? changeSpace(spaceKey, (now) => showStudio(now, undefined))
                : openStudio(viewOf(id))
            }
            className={cn(
              "mr-1 flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
              open && "bg-foreground/10",
            )}
          >
            <LayoutGridIcon />
            <span className="max-w-32 truncate">
              {studios.length === 1 ? "Studio" : name}
            </span>
          </button>
        );
      })}
      <IconButton
        label={space.right ? "Hide the right side" : "Show the right side"}
        {...(rightKey === undefined ? {} : { shortcut: rightKey })}
        side="bottom"
        aria-pressed={space.right}
        className={space.right ? "bg-foreground/8" : undefined}
        onClick={toggleRight}
      >
        <PanelRightIcon />
      </IconButton>
      {(inStudio || (space.right && talks) || away) &&
      canCloseLeft(space) &&
      !(shell.narrow && !inStudio && !away) ? (
        <IconButton
          label={inStudio ? "Close the chat" : "Close"}
          side="bottom"
          onClick={() => changeSpace(spaceKey, closeLeft)}
        >
          <XIcon />
        </IconButton>
      ) : null}
    </>
  );
}
