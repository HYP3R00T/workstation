// A conversation's run state as the app shows it everywhere: its dot in lists, its StatusIcon where the mark has to say
// more, and a running timer while it works.
import { Hint, STATUS, StatusIcon } from "@workstation/ui";
import { useEffect, useState } from "react";
import {
  elapsed,
  failureText,
  type RunState,
  statusOf,
} from "@/state/conversations/run-state.ts";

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

/** The dot at the right end of a conversation's row. A failure keeps its icon, and nothing marks one that is done. */
export function RunStateDot({ state }: { state: RunState }) {
  if (state.kind === "idle") return null;
  return state.kind === "failed" ? (
    <RunStateIcon state={state} named />
  ) : (
    <StatusIcon status={statusOf(state.kind)} dot />
  );
}

/** The status icon of a run state, named for screen readers, and on hover where nothing beside it names it. */
export function RunStateIcon({
  state,
  stopped = false,
  named = false,
}: {
  state: RunState;
  /** An idle conversation whose last run was stopped. */
  stopped?: boolean;
  /** Words beside it say the state already. */
  named?: boolean;
}) {
  const status = statusOf(state.kind, stopped);
  const label =
    state.kind === "failed"
      ? `Failed: ${failureText(state.reason)}`
      : STATUS[status].label;
  return (
    <Hint
      label={named || status === "done" ? undefined : label}
      render={<span className="flex items-center" />}
    >
      <StatusIcon status={status} label={label} />
    </Hint>
  );
}

/** How long a working run has gone, ticking; nothing in any other state. */
export function RunStateTimer({ state }: { state: RunState }) {
  const on = state.kind === "working" && state.since !== undefined;
  const now = useNow(on);
  if (state.kind !== "working" || state.since === undefined) return null;
  return <span>{elapsed(now - state.since)}</span>;
}
