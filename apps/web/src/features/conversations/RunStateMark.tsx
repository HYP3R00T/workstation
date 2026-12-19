// A conversation's run state as the app shows it everywhere: its StatusIcon (the dot form in tight places such as
// tabs) and, while it works, a running timer.
import { Hint, STATUS, StatusIcon } from "@workstation/ui";
import { useEffect, useState } from "react";
import { elapsed, failureText, type RunState, statusOf } from "./run-state.ts";

export { failureText };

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

/** The status icon of a run state, named in full for screen readers and on hover. */
export function RunStateIcon({
  state,
  stopped = false,
  dot = false,
  className,
}: {
  state: RunState;
  /** An idle conversation whose last run was stopped. */
  stopped?: boolean;
  /** The dot form, for tight places such as tabs. */
  dot?: boolean;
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
    <Hint label={label} render={<span className="flex items-center" />}>
      <StatusIcon
        status={status}
        dot={dot}
        label={label}
        {...(className === undefined ? {} : { className })}
      />
    </Hint>
  );
}

/** How long a working run has gone, ticking; nothing in any other state. */
export function RunStateTimer({ state }: { state: RunState }) {
  const on = state.kind === "working" && state.since !== undefined;
  const now = useNow(on);
  if (state.kind !== "working" || state.since === undefined) return null;
  return <span className="text-info">{elapsed(now - state.since)}</span>;
}
