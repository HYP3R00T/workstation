// A studio's screen in the main area. It is the studio's own code: a screen that throws is caught here, and a new build
// of the studio remounts it.

import type { StudioScreenProps } from "@workstation/studio-api";
import { EmptyState, ErrorBoundary } from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import { createElement, type FunctionComponent } from "react";
import { useStudios } from "./runtime.ts";

export function StudioMain() {
  const { view, loaded } = useStudios();
  const studio = view === undefined ? undefined : loaded[view.studio];
  const screen = studio?.screens.find((item) => item.id === view?.screen);
  if (view === undefined || studio === undefined || screen === undefined)
    return (
      <EmptyState
        icon={<LayoutGridIcon />}
        title={studio?.error ?? "Choose a screen"}
        description="A studio's screens are listed in the sidebar."
        className="h-full"
      />
    );
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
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
  );
}
