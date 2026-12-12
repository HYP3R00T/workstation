// The status bar's context meter: a small ring and the percentage of the model's context window the open conversation
// has used, with the numbers and what it has spent in the tooltip. A click opens the breakdown in the panel. It turns
// red when the window is nearly full, which is when compaction matters.
import type { ConversationSetup, UsageSummary } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { showPanelTab } from "@/features/panel/WorkPanel.tsx";
import { cn } from "@/lib/utils.ts";

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function ContextMeter({
  conversationId,
  busy,
  usage,
}: {
  conversationId: number | undefined;
  busy: boolean;
  usage: UsageSummary | undefined;
}) {
  const shell = useShell();
  const [context, setContext] = useState<ConversationSetup["context"]>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy is the reason to read again, when an answer ends
  useEffect(() => {
    setContext(undefined);
    if (conversationId === undefined) return;
    let current = true;
    void fetch(`/api/conversations/${conversationId}/setup`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ConversationSetup | undefined) => {
        if (current && body !== undefined) setContext(body.context);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversationId, busy]);
  if (context?.used === undefined || context.limit === undefined) return null;
  const fraction = Math.min(context.used / context.limit, 1);
  const percent = Math.round(fraction * 100);
  const full = fraction > 0.85;
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const spent =
    usage === undefined || usage.total.cost === 0
      ? ""
      : ` · $${usage.total.cost.toFixed(usage.total.cost < 1 ? 4 : 2)} spent`;
  const label = `Context ${percent}% · ${compact.format(context.used)} of ${compact.format(context.limit)}${spent}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            aria-label={label}
            onClick={() => {
              showPanelTab("context");
              shell.togglePanel(true);
            }}
            className={cn(
              "gap-1.5 px-1.5 font-normal tabular-nums text-muted-foreground hover:bg-sidebar-accent",
              full && "text-destructive",
            )}
          />
        }
      >
        <svg
          viewBox="0 0 16 16"
          className="size-4 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeWidth="2"
          />
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={`${circumference * fraction} ${circumference}`}
          />
        </svg>
        {percent}%
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}
