// The tabs over the main conversation: one for each conversation opened, the one shown marked. A click shows it,
// Alt+click or the middle button's neighbour opens it to the side, the middle button closes it, and tabs drag to a new
// place. Shown once two or more are open, or while a conversation is open to the side.
import type { Workspace } from "@workstation/protocol";
import { cn, Hint } from "@workstation/ui";
import { Columns2Icon, MessageSquareIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { RunStateIcon } from "@/features/conversations/RunStateMark.tsx";
import { runState, useUnreadSet } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import { closeTab, moveTab, openSide, useTabs } from "./tabs.ts";

export function TabStrip({
  workspace,
  shown,
  onShow,
  onNothingLeft,
}: {
  workspace: Workspace | undefined;
  /** The conversation in the main pane. */
  shown: number | undefined;
  onShow: (id: number) => void;
  /** The last tab was closed while shown. */
  onNothingLeft: () => void;
}) {
  const tabs = useTabs();
  const unread = useUnreadSet();
  const [dragging, setDragging] = useState<number>();
  // Threads are found in the list, not in tabs: the strip shows only while a thread is open to the side.
  if (workspace === undefined) return null;
  if (tabs.side === undefined) return null;
  const close = (id: number) => {
    const next = closeTab(id);
    if (id !== shown) return;
    if (next === undefined) onNothingLeft();
    else onShow(next);
  };
  const toSide = (id: number) => {
    if (id === shown) return;
    openSide(id);
  };
  const other = tabs.open.find((id) => id !== shown && id !== tabs.side);
  return (
    <div
      role="tablist"
      aria-label="Open conversations"
      className="flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto px-2 [scrollbar-width:none]"
    >
      {tabs.open.map((id) => {
        const info = workspace.conversations.find((item) => item.id === id);
        if (info === undefined) return null;
        const place = placeOf(workspace, id);
        const state = runState(info, unread.has(id));
        const active = id === shown;
        const coordinator = id === workspace.coordinator;
        return (
          <Hint
            key={id}
            label={`${info.title}${tabs.side === id ? " (open to the side)" : ""}\nAlt+click to open to the side; middle-click to close.`}
            render={
              <div
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                draggable
                onDragStart={(event) => {
                  setDragging(id);
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => setDragging(undefined)}
                onDragOver={(event) => {
                  if (dragging !== undefined) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragging !== undefined) moveTab(dragging, id);
                  setDragging(undefined);
                }}
                onClick={(event) => {
                  if (event.altKey) toSide(id);
                  else if (!active) onShow(id);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) close(id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") onShow(id);
                }}
                className={cn(
                  "group flex h-8 max-w-52 min-w-0 shrink-0 cursor-default items-center gap-1.5 rounded-t-md pr-1 pl-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-muted/60 text-foreground"
                    : "text-muted-foreground hover:bg-muted/30 hover:text-foreground",
                  tabs.side === id && "italic",
                )}
              />
            }
          >
            <span className="flex shrink-0 [&_svg]:size-3.5">
              {state.kind !== "idle" ? (
                <RunStateIcon state={state} dot />
              ) : place.project !== undefined && !coordinator ? (
                <ProjectIcon
                  icon={place.project.icon}
                  color={place.project.color}
                />
              ) : (
                <MessageSquareIcon />
              )}
            </span>
            <span className="min-w-0 truncate">
              {coordinator ? workspace.profile.name : info.title}
            </span>
            <Hint
              label="Close"
              render={
                <button
                  type="button"
                  aria-label={`Close ${info.title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    close(id);
                  }}
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
                    active ? "" : "opacity-0 group-hover:opacity-100",
                  )}
                />
              }
            >
              <XIcon />
            </Hint>
          </Hint>
        );
      })}
      <div className="flex-1" />
      <Hint
        label={
          tabs.side === undefined
            ? "Open another tab to the side"
            : "Close the side pane"
        }
        render={
          <button
            type="button"
            aria-label={
              tabs.side === undefined
                ? "Open a tab to the side"
                : "Close the side pane"
            }
            disabled={tabs.side === undefined && other === undefined}
            onClick={() =>
              openSide(tabs.side === undefined ? other : undefined)
            }
            className={cn(
              "mb-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:size-4",
              tabs.side !== undefined && "text-foreground",
            )}
          />
        }
      >
        <Columns2Icon />
      </Hint>
    </div>
  );
}
