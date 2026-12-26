// A studio's screen, which fills what it is given: moving between its screens is the studio's own to draw.
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { undo } from "./actions.tsx";
import { putAway, showIn, turnTo } from "./kept.ts";
import { retryStudio, screensToCome, useStudios } from "./runtime.ts";
import { select } from "./selection.ts";

export function StudioMain() {
  const { list, view, loaded } = useStudios();
  const studio = view === undefined ? undefined : loaded[view.studio];
  // An address that names only the studio opens its first screen.
  const screen =
    view?.screen === ""
      ? studio?.added.screens[0]
      : studio?.added.screens.find((item) => item.id === view?.screen);
  // What was selected on a screen is not selected once another is open. Before the next one shows, as one that stayed
  // loaded says at once what is selected on it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the screen is the trigger
  useLayoutEffect(() => () => select(undefined), [view?.studio, screen?.id]);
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
    // This mark, and the one above, are for Core's `studio_screen` tool, which looks at the screen alone.
    <div
      data-studio-screen={screen.id}
      data-studio={view.studio}
      className="h-full overflow-auto"
    >
      <Slot
        key={view.studio}
        studio={view.studio}
        screen={screen.id}
        params={view.params}
      />
    </div>
  );
}

/** Where the studio's screen is while it shows. It is drawn elsewhere (KeptStudios.tsx), so that it can stay loaded. */
function Slot({
  studio,
  screen,
  params,
}: {
  studio: string;
  screen: string;
  params: Record<string, string>;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const part = {
    kind: "screen" as const,
    id: screen,
    props: { params },
  };
  const latest = useRef(part);
  latest.current = part;
  // Before it is painted, and before this place leaves the page with what is in it.
  useLayoutEffect(() => {
    if (slot.current === null) return;
    showIn(slot.current, studio, latest.current);
    return () => putAway(studio);
  }, [studio]);
  const mark = JSON.stringify(part);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the mark is the part's contents
  useEffect(() => turnTo(studio, part), [mark]);
  return <div ref={slot} className="h-full" />;
}
