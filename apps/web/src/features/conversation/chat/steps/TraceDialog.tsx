// A run's steps: when each began, how long it took and what it cost, as bars over the run's time.

import type { RunTrace, TraceStep } from "@workstation/protocol";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Hint,
  Spinner,
} from "@workstation/ui";
import {
  BrainIcon,
  ChevronLeftIcon,
  CornerDownRightIcon,
  InfoIcon,
  WrenchIcon,
} from "lucide-react";
import { money, shortCount } from "@/components/UsageChip.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedTrace } from "@/state/window/trace.ts";

/** "340 ms", "12.4 s", "3 min 5 s". */
export function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** What a step cost, in a few words. */
export function costOf(step: TraceStep): string {
  if (step.kind === "model")
    return `${shortCount(step.input ?? 0)} in · ${shortCount(step.output ?? 0)} out`;
  return step.size === undefined ? "" : `${shortCount(step.size)} chars`;
}

const ICONS = { model: BrainIcon, tool: WrenchIcon, note: InfoIcon };

function Step({ step, run }: { step: TraceStep; run: RunTrace }) {
  const Icon = ICONS[step.kind];
  const whole = Math.max(1, run.ms);
  const left = Math.min(99, Math.max(0, ((step.at - run.at) / whole) * 100));
  const width = Math.min(100 - left, ((step.ms ?? 0) / whole) * 100);
  const child = step.conversationId;
  return (
    <li className="col-span-full grid grid-cols-subgrid items-center rounded-md px-2 py-1.5 hover:bg-muted/50">
      <Icon
        className={cn(
          "size-4",
          step.error === undefined
            ? "text-muted-foreground"
            : "text-destructive",
        )}
      />
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="truncate">{step.name}</span>
          {child === undefined ? null : (
            <Hint
              label="Its own steps"
              render={
                <button
                  type="button"
                  aria-label="Its own steps"
                  className="text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
                  onClick={() => askedTrace.set({ conversationId: child })}
                />
              }
            >
              <CornerDownRightIcon />
            </Hint>
          )}
        </span>
        {(step.error ?? step.text) === undefined ? null : (
          <span
            title={step.error ?? step.text}
            className={cn(
              "truncate text-xs",
              step.error === undefined
                ? "text-muted-foreground"
                : "text-destructive",
            )}
          >
            {step.error ?? step.text}
          </span>
        )}
      </span>
      <span aria-hidden className="relative h-2 rounded-full bg-muted">
        {step.kind === "note" ? null : (
          <span
            className={cn(
              "absolute inset-y-0 min-w-0.5 rounded-full",
              step.error !== undefined
                ? "bg-destructive"
                : step.kind === "model"
                  ? "bg-info"
                  : "bg-success",
            )}
            style={{ left: `${left}%`, width: `${width}%` }}
          />
        )}
      </span>
      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {costOf(step)}
      </span>
      <span className="text-right text-xs tabular-nums">
        {step.ms === undefined ? "" : took(step.ms)}
      </span>
    </li>
  );
}

/** Mounted once; opens on the run `askedTrace` names. */
export function TraceDialog() {
  const asked = askedTrace.use();
  const query = new URLSearchParams();
  if (asked?.entry !== undefined) query.set("entry", String(asked.entry));
  if (asked?.at !== undefined) query.set("at", String(asked.at));
  const { value: run, failed } = useFetched<RunTrace>(
    asked === undefined
      ? undefined
      : `/api/conversations/${asked.conversationId}/trace?${query}`,
  );
  if (asked === undefined) return null;
  const sum = (of: "input" | "cached" | "output" | "cost") =>
    (run?.steps ?? []).reduce((total, step) => total + (step[of] ?? 0), 0);
  const { previous } = run ?? {};
  return (
    <Dialog open onOpenChange={(open) => !open && askedTrace.set(undefined)}>
      <DialogContent size="xl" className="grid-cols-[minmax(0,1fr)] gap-0 p-0">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="truncate pr-8">
            {run?.text || "Trace"}
          </DialogTitle>
          {run === undefined ? null : (
            <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
              <span>
                {[
                  new Date(run.at).toLocaleString(),
                  took(run.ms),
                  `${shortCount(sum("input"))} in (${shortCount(sum("cached"))} cached)`,
                  `${shortCount(sum("output"))} out`,
                  ...(sum("cost") > 0 ? [money(sum("cost"))] : []),
                ].join(" · ")}
              </span>
              {previous === undefined ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() =>
                    askedTrace.set({
                      conversationId: run.conversationId,
                      entry: previous,
                    })
                  }
                >
                  <ChevronLeftIcon />
                  The one before
                </Button>
              )}
            </div>
          )}
        </DialogHeader>
        <div className="@container max-h-[70dvh] min-h-24 overflow-y-auto px-3 pb-4">
          {failed ? (
            <ErrorLine className="px-2 text-sm">
              Its steps could not be read.
            </ErrorLine>
          ) : run === undefined ? (
            <Spinner className="mx-auto my-6" />
          ) : (
            <ol className="grid grid-cols-[1.5rem_minmax(0,1fr)_3rem_auto_auto] gap-x-3 @lg:grid-cols-[1.5rem_minmax(0,1fr)_8rem_9rem_5rem]">
              {run.steps.map((step, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: steps of a read run never move
                <Step key={index} step={step} run={run} />
              ))}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
