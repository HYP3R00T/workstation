// A studio's screen: the studio owns the centre under a breadcrumb (the studio, the screen), its screens listed in the
// side column, and its chat beside it on demand. It is the studio's own code: a screen that
// throws is caught here, and a new build of the studio remounts it.

import type { StudioScreenProps } from "@workstation/studio-api";
import { cn, EmptyState, ErrorBoundary } from "@workstation/ui";
import { LayoutGridIcon, MessageSquareIcon } from "lucide-react";
import { createElement, type FunctionComponent } from "react";
import { Breadcrumb } from "@/app/Breadcrumb.tsx";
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
      <EmptyState
        icon={<LayoutGridIcon />}
        title={studio?.error ?? "Choose a screen"}
        description="A studio's screens open here."
        className="h-full"
      />
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Breadcrumb
        trail={[studio.info.name, screen.title]}
        action={
          <button
            type="button"
            aria-pressed={chatOpen}
            aria-label={chatOpen ? "Hide the chat" : "Show the chat"}
            title={
              chatOpen ? "Hide the chat" : "Show the chat beside the studio"
            }
            onClick={onToggleChat}
            className={cn(
              "grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4",
              chatOpen && "bg-muted text-foreground",
            )}
          >
            <MessageSquareIcon />
          </button>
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
