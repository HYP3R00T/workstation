// The quiet card around a widget: its icon and title, then what the widget draws. A widget that fails says so in its
// own card and leaves the page alone. Nothing that scrolls over Home's scene blurs what is behind it (`backdrop-blur`): each
// one is drawn anew in every frame of a scroll, and eleven of them took the desktop app from 145 frames a second to 34.
import { ErrorBoundary } from "@workstation/ui";
import type { ComponentType } from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import type { Widget } from "./widgets.ts";

export function WidgetFrame({
  widget: { info, component },
  projectId,
}: {
  widget: Widget;
  projectId?: string;
}) {
  const Content = component as ComponentType<{ projectId?: string }>;
  return (
    <section
      aria-label={info.title}
      data-widget={info.id}
      className="flex h-full min-w-0 flex-col gap-3 rounded-xl bg-card/95 p-4"
    >
      <h2 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <NamedIcon name={info.icon} />
        <span className="min-w-0 flex-1 truncate">{info.title}</span>
      </h2>
      <div className="-mx-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-1">
        <ErrorBoundary
          where={`widget ${info.id}`}
          fallback={
            <p className="text-sm text-destructive">This widget failed.</p>
          }
        >
          <Content {...(projectId === undefined ? {} : { projectId })} />
        </ErrorBoundary>
      </div>
    </section>
  );
}
