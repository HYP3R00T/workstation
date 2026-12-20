// A studio's screen: the studio owns the centre under a breadcrumb (the studio, the screen), its screens listed in the
// side column, and its chat beside it on demand. It is the studio's own code: a screen that
// throws is caught here, and a new build of the studio remounts it.

import type { StudioScreenProps } from "@workstation/studio-api";
import {
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorBoundary,
  Hint,
  PageHeader,
} from "@workstation/ui";
import { LayoutGridIcon, MessageSquareIcon } from "lucide-react";
import { createElement, type FunctionComponent } from "react";
import { useStudios } from "./runtime.ts";

export function StudioMain({
  chatOpen,
  onToggleChat,
}: {
  chatOpen: boolean;
  onToggleChat: () => void;
}) {
  const { view, loaded } = useStudios();
  const studio = view === undefined ? undefined : loaded[view.studio];
  const screen = studio?.screens.find((item) => item.id === view?.screen);
  if (view === undefined || studio === undefined || screen === undefined)
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LayoutGridIcon />
          </EmptyMedia>
          <EmptyTitle>{studio?.error ?? "Choose a screen"}</EmptyTitle>
          <EmptyDescription>A studio's screens open here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={[studio.info.name, screen.title]}
        actions={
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
        }
      />
      <div className="min-h-0 flex-1 overflow-auto">
        <ErrorBoundary
          where={`studio ${studio.info.name}`}
          key={`${view.studio}:${view.screen}:${studio.version}`}
        >
          {createElement(
            screen.component as FunctionComponent<StudioScreenProps>,
            { params: view.params },
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
