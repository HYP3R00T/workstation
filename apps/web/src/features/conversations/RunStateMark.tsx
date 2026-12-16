// The mark at a conversation row's right end: a spinner and timer while it works, a dot while it waits on you or
// finished unseen, and an alert when it failed.
import { cn } from "@workstation/ui";
import { CircleAlertIcon, LoaderCircleIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { elapsed, type RunState } from "./run-state.ts";

/** Re-renders every second while `on`, for a live timer. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

const LABEL: Record<RunState["kind"], string> = {
  working: "Working",
  waiting: "Waiting on you",
  failed: "Failed",
  unread: "Finished, not opened yet",
  idle: "",
};

/** Durable's reasons a run ended without an answer, in words. */
const FAILURE: Record<string, string> = {
  model_error: "the model returned an error",
  no_model: "its model is not available",
  faulted: "something in Core failed",
  orphaned: "its work could not continue",
  interrupted: "Core restarted mid-answer",
  restart_limit: "it was cut off too many times",
  nothing_to_answer: "there was nothing to answer",
  turn_limit: "it reached its tool step limit",
};

/** The small mark at a conversation row's right end; nothing while it is idle and read. */
export function RunStateMark({ state }: { state: RunState }) {
  const now = useNow(state.kind === "working" && state.since !== undefined);
  if (state.kind === "idle") return null;
  const label =
    state.kind === "failed"
      ? `Stopped without an answer: ${FAILURE[state.reason] ?? state.reason}`
      : LABEL[state.kind];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="flex items-center gap-1.5"
    >
      {state.kind === "working" ? (
        <>
          {state.since === undefined ? null : (
            <span>{elapsed(now - state.since)}</span>
          )}
          <LoaderCircleIcon className="mr-px size-3.5 animate-spin" />
        </>
      ) : state.kind === "failed" ? (
        <CircleAlertIcon className="mr-px size-3.5 text-destructive" />
      ) : (
        <span
          className={cn(
            "mx-1 size-2 rounded-full",
            state.kind === "waiting"
              ? "bg-warning animate-pulse"
              : "bg-primary",
          )}
        />
      )}
    </span>
  );
}
