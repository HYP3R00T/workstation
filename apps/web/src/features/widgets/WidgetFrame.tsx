// The quiet card around a widget: its icon and title, then what the widget draws. A widget that fails says so in its
// own card and leaves the page alone.
import { ErrorBoundary } from "@workstation/ui";
import type { ComponentType } from "react";
import { WidgetIcon } from "./WidgetIcon.tsx";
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
      className="flex h-full min-h-36 min-w-0 flex-col gap-3 rounded-xl bg-card/85 p-4 backdrop-blur-md"
    >
      <h2 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <WidgetIcon name={info.icon} />
        <span className="flex-1">{info.title}</span>
      </h2>
      <ErrorBoundary
        where={`widget ${info.id}`}
        fallback={
          <p className="text-sm text-destructive">This widget failed.</p>
        }
      >
        <Content {...(projectId === undefined ? {} : { projectId })} />
      </ErrorBoundary>
    </section>
  );
}
