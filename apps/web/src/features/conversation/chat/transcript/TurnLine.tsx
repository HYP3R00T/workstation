// The line over an answer: how long it took, how many steps, and how many of them failed. It opens the steps. While the
// agent works, a second line says what it does now.
import { cn, STATUS } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type ActivityPart,
  countFailed,
  countSteps,
  nowDoing,
} from "@/features/conversation/chat/steps/activity.ts";
import { workTime } from "@/features/conversation/chat/steps/work-groups.ts";
import { showAnswer, useShownAnswer } from "@/state/window/shown-answer.ts";
import { useTools } from "@/state/window/side-tools.ts";

export function TurnLine({
  conversationId,
  entry,
  newest,
  has,
  parts,
  writing,
  took,
  behind,
  status,
  running,
  onSteps,
}: {
  conversationId: number | undefined;
  entry: number | undefined;
  newest: boolean;
  has: (entry: number) => boolean;
  parts: readonly ActivityPart[];
  writing: string | undefined;
  took: number | undefined;
  /** A step of it went on in the background. */
  behind: boolean;
  status: string;
  /** How long it has worked at a moment, while it does. */
  running: ((now: number) => number) | undefined;
  onSteps: (() => void) | undefined;
}) {
  const tools = useTools(conversationId);
  const picked = useShownAnswer(conversationId);
  const open =
    onSteps === undefined &&
    tools.view === "activity" &&
    (picked === undefined ? newest : has(picked));
  const [now, setNow] = useState(Date.now);
  const working = status === "Working";
  const ticking = working && running !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const soFar = ticking ? running(now) : 0;
  const title =
    status === "Worked" && took !== undefined
      ? `Worked for ${workTime(took)}`
      : status === "Stopped" && took !== undefined
        ? `Stopped after ${workTime(took)}`
        : soFar >= 1000
          ? `Working ${workTime(soFar)}`
          : status;
  const steps = countSteps(parts);
  const failed = countFailed(parts);
  const press = () => {
    if (onSteps !== undefined) return onSteps();
    if (conversationId === undefined) return;
    if (open) return tools.close();
    showAnswer(conversationId, entry);
    tools.open("activity");
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <button
        type="button"
        aria-expanded={open}
        title={open ? "Hide the steps" : "Show the steps"}
        onClick={press}
        className={cn(
          "flex min-h-6 max-w-full flex-wrap items-center gap-x-3.5 rounded-md text-left text-sm text-muted-foreground tabular-nums outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-8",
          open && "text-foreground",
        )}
      >
        <span className={cn(status === STATUS.waiting.label && "text-info")}>
          {title}
        </span>
        {steps === 0 ? null : (
          <span>
            {steps} {steps === 1 ? "step" : "steps"}
          </span>
        )}
        {behind ? <span>1 in the background</span> : null}
        {failed === 0 ? null : (
          <span className="text-destructive">{failed} failed</span>
        )}
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {working ? (
        <p className="shimmer shimmer-duration-2600 max-w-full truncate text-muted-foreground">
          {nowDoing(parts, writing)}
        </p>
      ) : null}
    </div>
  );
}
