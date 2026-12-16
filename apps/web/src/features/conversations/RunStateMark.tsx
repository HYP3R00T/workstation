// A conversation's run state as the app shows it everywhere: its status icon (blue spinner while it works, amber while
// it waits on you, red when it failed, green when it finished unseen, grey when stopped or done) and, while it works,
// a running timer.
import { STATUS, StatusIcon } from "@workstation/ui";
import { useEffect, useState } from "react";
import { elapsed, type RunState, statusOf } from "./run-state.ts";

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

/** Why a run failed, in words. */
export function failureText(reason: string): string {
  return FAILURE[reason] ?? reason;
}

/** The status icon of a run state, named in full for screen readers and on hover. */
export function RunStateIcon({
  state,
  stopped = false,
  className,
}: {
  state: RunState;
  /** An idle conversation whose last run was stopped. */
  stopped?: boolean;
  className?: string;
}) {
  const status = statusOf(state.kind, stopped);
  const label =
    state.kind === "failed"
      ? `Failed: ${failureText(state.reason)}`
      : status === "new"
        ? "Finished, not opened yet"
        : STATUS[status].label;
  return (
    <span title={label} className="flex items-center">
      <StatusIcon
        status={status}
        label={label}
        {...(className === undefined ? {} : { className })}
      />
    </span>
  );
}

/** How long a working run has gone, ticking; nothing in any other state. */
export function RunStateTimer({ state }: { state: RunState }) {
  const on = state.kind === "working" && state.since !== undefined;
  const now = useNow(on);
  if (state.kind !== "working" || state.since === undefined) return null;
  return <span className="text-info">{elapsed(now - state.since)}</span>;
}
