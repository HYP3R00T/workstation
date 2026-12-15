// The status bar's context meter: a small ring and the percentage of the model's context window the open conversation
// has used, with the numbers and what it has spent in the tooltip. A click opens the breakdown in the panel. It turns
// red when the window is nearly full, which is when compaction matters.
import type { ConversationSetup, UsageSummary } from "@workstation/protocol";
import {
  Button,
  cn,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workstation/ui";
import { useEffect, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import {
  ContextBar,
  ContextRows,
  ExtraRow,
  partsOf,
} from "./ContextBreakdown.tsx";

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
  const [setup, setSetup] = useState<ConversationSetup>();
  const context = setup?.context;
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy is the reason to read again, when an answer ends
  useEffect(() => {
    setSetup(undefined);
    if (conversationId === undefined) return;
    let current = true;
    void fetch(`/api/conversations/${conversationId}/setup`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ConversationSetup | undefined) => {
        if (current && body !== undefined) setSetup(body);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversationId, busy]);
  if (
    setup === undefined ||
    context?.used === undefined ||
    context.limit === undefined
  )
    return null;
  const parts = partsOf(setup);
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
              try {
                const stored = JSON.parse(
                  localStorage.getItem("workstation.setup.sections") ?? "{}",
                ) as Record<string, boolean>;
                localStorage.setItem(
                  "workstation.setup.sections",
                  JSON.stringify({ ...stored, "panel-context": true }),
                );
              } catch {
                // Keep existing state.
              }
              if (!shell.isOpen("right")) shell.toggle("right");
              requestAnimationFrame(() =>
                document
                  .querySelector('#sidebar-right [aria-label="Context"]')
                  ?.scrollIntoView({ block: "start", behavior: "smooth" }),
              );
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
      <TooltipContent
        side="top"
        arrow={false}
        className="w-72 flex-col items-stretch gap-2 border bg-popover p-3 text-popover-foreground shadow-md"
      >
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">Context</span>
          <span className="text-muted-foreground tabular-nums">
            {percent}% · {compact.format(context.used)} of{" "}
            {compact.format(context.limit)}
          </span>
        </div>
        <ContextBar parts={parts} scale={context.limit} label={label} />
        <ContextRows
          parts={parts}
          scale={context.limit}
          limit={context.limit}
          total={context.used}
          items={false}
        >
          {usage === undefined || usage.total.cost === 0 ? null : (
            <ExtraRow
              label="Spent"
              tokens={usage.total.totalTokens}
              value={`$${usage.total.cost.toFixed(usage.total.cost < 1 ? 4 : 2)}`}
            />
          )}
        </ContextRows>
      </TooltipContent>
    </Tooltip>
  );
}
