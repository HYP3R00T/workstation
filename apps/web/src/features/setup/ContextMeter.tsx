// The status bar's context meter: a small ring and the percentage of the model's context window the open conversation
// has used. A click opens a popover with the numbers, what it has spent, Compact now and a way to the full breakdown
// in the panel. It is grey with room to spare, amber from 60% and red from 85%, when compaction starts to matter.
import type { ConversationSetup, UsageSummary } from "@workstation/protocol";
import {
  Button,
  cn,
  Hint,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { ListTreeIcon, ShrinkIcon } from "lucide-react";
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

/** Asks Core to summarize older messages now; a problem to show, or undefined when it did. */
async function compactConversation(id: number): Promise<string | undefined> {
  const response = await fetch(`/api/conversations/${id}/compact`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }).catch(() => undefined);
  if (response === undefined) return "Core did not answer. Is it running?";
  const body = (await response.json().catch(() => ({}))) as {
    compacted?: boolean;
    error?: string;
  };
  if (!response.ok) return body.error ?? `Core answered ${response.status}.`;
  return body.compacted === false
    ? "There is too little to summarize yet."
    : undefined;
}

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
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** Bumped after a compaction, to read the context again. */
  const [read, setRead] = useState(0);
  const context = setup?.context;
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy and read are the reasons to read again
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
  }, [conversationId, busy, read]);
  if (
    conversationId === undefined ||
    setup === undefined ||
    context?.used === undefined ||
    context.limit === undefined
  )
    return null;
  const parts = partsOf(setup);
  const fraction = Math.min(context.used / context.limit, 1);
  const percent = Math.round(fraction * 100);
  const full = fraction > 0.85;
  const filling = !full && fraction >= 0.6;
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const spent =
    usage === undefined || usage.total.cost === 0
      ? ""
      : ` · $${usage.total.cost.toFixed(usage.total.cost < 1 ? 4 : 2)} spent`;
  const label = `Context ${percent}% · ${compact.format(context.used)} of ${compact.format(context.limit)}${spent}`;
  const showBreakdown = () => {
    setOpen(false);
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
  };
  const compactNow = async () => {
    setCompacting(true);
    setProblem(undefined);
    const failed = await compactConversation(conversationId);
    setCompacting(false);
    setProblem(failed);
    setRead((count) => count + 1);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setProblem(undefined);
      }}
    >
      <PopoverTrigger
        render={
          <Hint
            label={label}
            render={
              <Button
                variant="ghost"
                size="xs"
                aria-label={label}
                className={cn(
                  "gap-1.5 px-1.5 font-normal tabular-nums text-muted-foreground hover:bg-sidebar-accent",
                  filling && "text-warning",
                  full && "text-destructive",
                )}
              />
            }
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
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-72 gap-2 p-3"
      >
        <div className="flex items-baseline justify-between text-xs">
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
        {problem === undefined ? null : (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
        <div className="flex items-center gap-2 pt-1">
          <Hint
            label={busy ? "Wait for the answer to finish" : undefined}
            render={
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || compacting}
                onClick={() => void compactNow()}
              />
            }
          >
            <ShrinkIcon />
            {compacting ? "Summarizing…" : "Compact now"}
          </Hint>
          <span className="flex-1" />
          <Button size="sm" variant="ghost" onClick={showBreakdown}>
            <ListTreeIcon />
            Breakdown
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
