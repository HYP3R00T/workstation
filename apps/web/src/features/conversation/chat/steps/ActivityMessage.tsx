import { OWN_WIDGET, type Provenance } from "@workstation/protocol";
import {
  Bubble,
  BubbleContent,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import {
  BotIcon,
  CalendarClockIcon,
  CpuIcon,
  EyeIcon,
  LayoutGridIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Markdown } from "@/components/Markdown.tsx";

/** Agent-to-agent and system inputs stay available in the activity trace. */
export function ActivityMessage({
  text,
  from,
  children,
  visible = false,
}: {
  text: string;
  from: Provenance;
  children?: ReactNode;
  visible?: boolean;
}) {
  const { source, wake } = from;
  const Icon =
    source.kind === "agent"
      ? BotIcon
      : source.kind === "schedule"
        ? CalendarClockIcon
        : source.kind === "studio"
          ? LayoutGridIcon
          : source.kind === "preview"
            ? EyeIcon
            : CpuIcon;
  const sender = source.name ?? "an agent";
  // Named for who actually sent it: a handoff is the sender's, never the owner's.
  const label =
    wake === "worker_report"
      ? `Report from ${sender}`
      : wake === "worker_message"
        ? `From ${sender}, working beside it`
        : wake === "delegation"
          ? `Delegated by ${sender}`
          : source.kind === "schedule"
            ? `Scheduled input${source.name ? ` · ${source.name}` : ""}`
            : source.kind === "studio"
              ? `${source.id?.startsWith(OWN_WIDGET) ? "Widget" : "Studio"} input${source.name ? ` · ${source.name}` : ""}`
              : source.kind === "preview"
                ? "From a preview"
                : `Workstation input${source.name ? ` · ${source.name}` : ""}`;
  const details = (
    <>
      <Markdown text={text} />
      {children}
      {from.reference === undefined ? null : (
        // Evidence of the owner's words, not a new message from them.
        <figure className="flex flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2">
          <figcaption className="text-xs text-muted-foreground">
            The owner's original request
          </figcaption>
          <blockquote className="whitespace-pre-wrap text-sm">
            {from.reference.text}
          </blockquote>
        </figure>
      )}
      {from.handoff === undefined ? null : (
        <p className="text-xs text-muted-foreground">
          Handoff <code className="font-mono">{from.handoff}</code>
          {from.relatesTo === undefined ? null : (
            <>
              {" "}
              follows <code className="font-mono">{from.relatesTo}</code>
            </>
          )}
        </p>
      )}
    </>
  );
  const heading = (
    <TraceLine className="text-xs">
      <TraceIcon>
        <Icon className="size-3.5" />
      </TraceIcon>
      <TraceTitle className="truncate font-normal text-muted-foreground">
        {label}
        {from.relatesTo === undefined ? "" : " · follow-up"}
      </TraceTitle>
    </TraceLine>
  );
  const bubble = (
    <Bubble variant="muted" className="max-w-[85%]">
      <BubbleContent className="flex flex-col gap-2 rounded-[18px] px-4 py-2.5 text-(length:--chat-text)">
        {details}
      </BubbleContent>
    </Bubble>
  );
  if (visible)
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {heading}
        {bubble}
      </div>
    );
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>{heading}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="ml-0 flex flex-col gap-2 border-l-0 pl-6 text-sm">
          {bubble}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
