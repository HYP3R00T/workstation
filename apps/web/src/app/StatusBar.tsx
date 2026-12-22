// The status bar, on every screen: facts about the machine, left to right, and each opens the screen that explains it.
// The machine and whether it answers; how many agents are running; how many things need you; the open studio; tokens
// spent; the machine's load. Nothing here belongs to one conversation: its model and context sit by its message box.
// It changes with what matters: a quiet machine says "Nothing running". Over Home's scene it turns translucent. No
// view toggles: the panes are opened from where they belong (the toolbox from the thread's bar, the terminal from the
// toolbox).
import type { UpdateCheck, Workspace } from "@workstation/protocol";
import { cn, Hint, StatusDot, StatusIcon } from "@workstation/ui";
import { ArrowUpCircleIcon, LayoutGridIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Status } from "@/features/chat/conversation-state.ts";
import { runState } from "@/features/conversations/run-state.ts";
import { useNeedsYouCount } from "@/features/inbox/inbox-entries.ts";
import {
  fullest,
  gigabytes,
  useMachine,
  useSubscriptions,
  useSwitchAt,
  useUsageDays,
  useUsageTotal,
} from "@/features/machines/use-machine.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useShell } from "./shell-context.ts";

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 0,
});

export function StatusBar({
  status,
  workspace,
  studio,
  onOpen,
}: {
  status: Status;
  workspace?: Workspace | undefined;
  /** The open studio's name, while one is on screen. */
  studio?: string | undefined;
  /** Opens a conversation: a parked question's, from its count. */
  onOpen?: (id: number) => void;
}) {
  const shell = useShell();
  const machine = useMachine();
  const spent = useUsageTotal();
  const today = useUsageDays()?.at(-1);
  // Only what is nearly used up or out; the rest is on the Usage page.
  const switchAt = useSwitchAt();
  const tight = useSubscriptions().filter(
    (item) => (fullest(item) ?? 0) >= switchAt,
  );
  const conversations = workspace?.conversations ?? [];
  const running = conversations.filter(
    (item) => runState(item, false).kind === "working",
  ).length;
  const needsYou = useNeedsYouCount(workspace);
  const parked = conversations.filter(
    (item) => item.archived !== true && runState(item, false).kind === "parked",
  );
  const connected = status === "live";
  // Core checks for an update every few hours; this reads its last answer now and then.
  const update = useFetched<UpdateCheck>(
    "/api/about/updates",
    10 * 60 * 1000,
  ).value;
  return (
    <footer
      // The same solid surface as the rail, so the two frame the page together; a hairline marks where they meet it.
      // It never widens the page: on a narrow screen it clips what does not fit, and the machine's load, the least
      // urgent fact, is left to the Activity screen.
      className="flex h-7 min-w-0 shrink-0 items-center gap-0.5 overflow-hidden border-border/70 border-t bg-sidebar px-2 text-xs text-muted-foreground"
    >
      <Segment
        label={`${machine?.hostname ?? "This computer"}: ${connected ? "connected" : status}`}
        onClick={() => shell.selectActivity("activity")}
      >
        <StatusDot tone={connected ? "success" : "danger"} />
        {machine?.hostname ?? "This computer"}
      </Segment>
      <Segment
        label={running === 0 ? "Nothing running" : `${running} running`}
        onClick={() => shell.selectActivity("activity")}
      >
        {running === 0 ? (
          "Nothing running"
        ) : (
          <>
            <StatusIcon status="working" dot />
            {running} running
          </>
        )}
      </Segment>
      {needsYou === 0 ? null : (
        <Segment
          label={`${needsYou} need${needsYou === 1 ? "s" : ""} you`}
          className="text-foreground"
          onClick={() => shell.selectActivity("inbox")}
        >
          <StatusIcon status="waiting" dot />
          {needsYou} need{needsYou === 1 ? "s" : ""} you
        </Segment>
      )}
      {parked.length === 0 ? null : (
        <Segment
          label={`${parked.length} parked: open ${parked.length === 1 ? "it" : "the first"}`}
          onClick={() => {
            const first = parked[0];
            if (first !== undefined) onOpen?.(first.id);
          }}
        >
          <StatusIcon status="parked" dot />
          {parked.length} parked
        </Segment>
      )}
      {studio === undefined ? null : (
        <Segment
          label={`${studio}: open`}
          onClick={() => shell.selectActivity("studios")}
        >
          <LayoutGridIcon className="size-3" />
          {studio}
        </Segment>
      )}
      <div className="flex-1" />
      {update?.status === "behind" || update?.running === true ? (
        <Segment
          label={
            update.running === true
              ? "Updating Workstation"
              : "An update is ready: open About"
          }
          className="text-foreground"
          onClick={() => shell.openPreferences("about")}
        >
          <ArrowUpCircleIcon
            className={cn("size-3", update.running === true && "animate-pulse")}
          />
          {update.running === true ? "Updating" : "Update"}
        </Segment>
      ) : null}
      {tight.map((item) => (
        <Segment
          key={item.provider}
          label={`${item.name} ${item.out === undefined ? "is nearly used up" : "reached its limit"}${item.standIn === undefined ? "" : `: work goes to ${item.standIn}`}`}
          className="text-warning"
          onClick={() => shell.selectActivity("usage")}
        >
          {item.name}{" "}
          {item.out === undefined
            ? `${Math.round(fullest(item) ?? 0)}%`
            : "at its limit"}
        </Segment>
      ))}
      {today?.tokens !== undefined ? (
        <Segment
          label="Tokens spent on this machine today"
          onClick={() => shell.selectActivity("usage")}
        >
          {compact.format(today.tokens)} today
        </Segment>
      ) : spent === undefined || spent.total.totalTokens === 0 ? null : (
        <Segment
          label="Tokens spent on this machine, all time"
          onClick={() => shell.selectActivity("usage")}
        >
          {compact.format(spent.total.totalTokens)} tokens
        </Segment>
      )}
      {machine === undefined ? null : (
        <Segment
          label="Machine load"
          className="max-sm:hidden"
          onClick={() => shell.selectActivity("activity")}
        >
          <span className={cn(machine.cpu >= 85 && "text-warning")}>
            CPU {machine.cpu}%
          </span>
          <span className="text-muted-foreground/50">·</span>
          RAM {gigabytes(machine.memoryUsed)}
        </Segment>
      )}
    </footer>
  );
}

/** One fact: a button that opens the screen behind it. */
function Segment({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Hint
      label={label}
      render={
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn(
            "flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 tabular-nums outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        />
      }
    >
      {children}
    </Hint>
  );
}
