// A studio's screen: the studio owns the centre under a breadcrumb (the studio, the screen), its screens listed in the
// side column, and its chat beside it on demand.

import {
  Button,
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  PageHeader,
} from "@workstation/ui";
import { LayoutGridIcon, MessageSquareIcon } from "lucide-react";
import { useEffect } from "react";
import { undo } from "./actions.tsx";
import { PointButton } from "./PointButton.tsx";
import { retryStudio, screensToCome, useStudios } from "./runtime.ts";
import { StudioFrame } from "./StudioFrame.tsx";
import { select } from "./selection.ts";

export function StudioMain({
  chatOpen,
  onToggleChat,
}: {
  chatOpen: boolean;
  onToggleChat: () => void;
}) {
  const { list, view, loaded } = useStudios();
  const studio = view === undefined ? undefined : loaded[view.studio];
  // An address that names only the studio opens its first screen.
  const screen =
    view?.screen === ""
      ? studio?.added.screens[0]
      : studio?.added.screens.find((item) => item.id === view?.screen);
  // What was selected on a screen is not selected once another is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the screen is the trigger
  useEffect(() => () => select(undefined), [view?.studio, screen?.id]);
  const id = studio?.info.id;
  // Ctrl+Z takes back the last change to the studio's data; in a field it stays the field's own.
  useEffect(() => {
    if (id === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "z" ||
        (event.target as Element | null)?.closest?.(
          "input, textarea, [contenteditable]",
        )
      )
        return;
      event.preventDefault();
      void undo(id, { redo: event.shiftKey });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [id]);
  const info = list?.studios.find((item) => item.id === view?.studio);
  if (screensToCome(info, studio))
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading its screens…
      </p>
    );
  if (view === undefined || studio === undefined || screen === undefined)
    return (
      <Empty
        data-studio-missing={studio === undefined ? undefined : ""}
        className="h-full"
      >
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LayoutGridIcon />
          </EmptyMedia>
          <EmptyTitle>{studio?.error ?? "Choose a screen"}</EmptyTitle>
          <EmptyDescription>A studio's screens open here.</EmptyDescription>
        </EmptyHeader>
        {studio?.error !== undefined && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void retryStudio(studio.info.id)}
          >
            Retry
          </Button>
        )}
      </Empty>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={[studio.info.name, screen.title]}
        actions={
          <>
            <PointButton />
            <Hint
              label={
                chatOpen ? "Hide the chat" : "Show the chat beside the studio"
              }
              render={
                <button
                  type="button"
                  aria-pressed={chatOpen}
                  aria-label={chatOpen ? "Hide the chat" : "Show the chat"}
                  onClick={onToggleChat}
                  className={cn(
                    "grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4",
                    chatOpen && "bg-muted text-foreground",
                  )}
                />
              }
            >
              <MessageSquareIcon />
            </Hint>
          </>
        }
      />
      {/* This mark, and the one above, are for Core's `studio_screen` tool, which looks at the screen alone. */}
      <div
        data-studio-screen={screen.id}
        data-studio={view.studio}
        className="min-h-0 flex-1 overflow-auto"
      >
        <StudioFrame
          studio={studio}
          part={{
            kind: "screen",
            id: screen.id,
            props: { params: view.params },
          }}
        />
      </div>
    </div>
  );
}
