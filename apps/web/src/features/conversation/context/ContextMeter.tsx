// How full a conversation's context is, by its message box: the percentage of the model's context window it has used, in
// the colour of its level. A click opens a popover with the numbers, what it has spent, Compact now and a way to the full
// breakdown in the panel.

import type { ConversationSetup, UsageSummary } from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  Hint,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { ListTreeIcon, ShrinkIcon } from "lucide-react";
import { useState } from "react";
import { compactConversation } from "@/lib/api.ts";
import { LEVEL_TEXT, levelOf } from "@/lib/level.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useTools } from "@/state/window/side-tools.ts";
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
  const tools = useTools(conversationId);
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { value: setup, reload } = useFetched<ConversationSetup>(
    conversationId === undefined
      ? undefined
      : `/api/conversations/${conversationId}/setup`,
    0,
    busy,
  );
  const context = setup?.context;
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
  const level = levelOf(percent);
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
    tools.open("setup");
  };
  const compactNow = async () => {
    setCompacting(true);
    setProblem(undefined);
    const failed = await compactConversation(conversationId);
    setCompacting(false);
    setProblem(failed);
    reload();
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
                className="gap-1.5 px-2 text-[13px] font-normal tabular-nums text-muted-foreground hover:bg-sidebar-accent"
              />
            }
          />
        }
      >
        <span className="max-sm:sr-only">Context</span>
        <span
          className={cn("transition-colors duration-700", LEVEL_TEXT[level])}
        >
          {percent}%
        </span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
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
        <ErrorLine>{problem}</ErrorLine>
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
