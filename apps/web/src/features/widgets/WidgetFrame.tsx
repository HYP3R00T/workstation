// The quiet card around a widget: its icon and title, then what the widget draws. A widget that fails says so in its
// own card and leaves the page alone. Nothing that scrolls over Home's scene blurs what is behind it (`backdrop-blur`): each
// one is drawn anew in every frame of a scroll, and eleven of them took the desktop app from 145 frames a second to 34.
import { cn, ErrorBoundary } from "@workstation/ui";
import { type ComponentType, useLayoutEffect, useRef } from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { MostHeightContext } from "./heights.ts";
import type { Widget } from "./widgets.ts";

/** The card without its content, in pixels: its padding, the title and the gap under it. */
const ROUND = 60;

export function WidgetFrame({
  widget: { info, component },
  projectId,
  most,
  onHeight,
}: {
  widget: Widget;
  projectId?: string;
  /** Set for a card as high as what it shows: the most it may be, in pixels. Any other fills its place. */
  most?: number | undefined;
  /** Told how high such a card is, now and when that changes. */
  onHeight?: (height: number) => void;
}) {
  const Content = component as ComponentType<{ projectId?: string }>;
  const content = useRef<HTMLDivElement>(null);
  const tell = useRef(onHeight);
  tell.current = onHeight;
  const fits = most !== undefined;
  useLayoutEffect(() => {
    const element = content.current;
    if (element === null || !fits) return;
    const measure = () => {
      // One that is hidden has none.
      if (element.offsetHeight > 0)
        tell.current?.(element.offsetHeight + ROUND);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fits]);
  return (
    <section
      aria-label={info.title}
      data-widget={info.id}
      className="flex h-full min-w-0 flex-col gap-3 rounded-xl bg-card/95 p-4 ring-1 ring-border/60"
    >
      <h2 className="flex h-4 shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground">
        <NamedIcon name={info.icon} />
        <span className="min-w-0 flex-1 truncate">{info.title}</span>
      </h2>
      <div
        className={cn(
          "-mx-1 min-h-0 flex-1 overflow-x-hidden px-1",
          fits ? "overflow-y-hidden" : "overflow-y-auto",
        )}
      >
        <div ref={content} className={fits ? undefined : "h-full"}>
          <MostHeightContext value={fits ? most - ROUND : undefined}>
            <ErrorBoundary
              where={`widget ${info.id}`}
              fallback={
                <p className="text-sm text-destructive">This widget failed.</p>
              }
            >
              <Content {...(projectId === undefined ? {} : { projectId })} />
            </ErrorBoundary>
          </MostHeightContext>
        </div>
      </div>
    </section>
  );
}
