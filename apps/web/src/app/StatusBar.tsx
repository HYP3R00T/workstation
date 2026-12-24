// The status bar, on every screen: facts about the machine, left to right, and each opens the screen that explains it.
// How many agents are running; how many things need you; the open studio; tokens spent; the machine's load. The machine
// is named only while it does not answer. Nothing here belongs to one conversation: its model and context sit by its
// message box. A count shows only while there is something to count. No view toggles: the panes are opened from where
// they belong (the toolbox from the thread's bar, the terminal from the toolbox).
import type { UpdateCheck, Workspace } from "@workstation/protocol";
import { cn, ErrorLine, Hint, StatusDot, StatusIcon } from "@workstation/ui";
import {
  ArrowUpCircleIcon,
  FlaskConicalIcon,
  KeyRoundIcon,
  LayoutGridIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { STATUS as CONNECTION } from "@/components/status.ts";
import { shortClient } from "@/features/account/format.ts";
import { useNeedsYou } from "@/features/inbox/inbox-entries.ts";
import { useTrial } from "@/features/preferences/use-trial.tsx";
import { newerText, useUpdate } from "@/features/preferences/use-update.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import type { Status } from "@/state/connection.ts";
import {
  CPU_BUSY,
  compactTokens,
  fullest,
  gigabytes,
  useMachine,
  useSubscriptions,
  useSwitchAt,
  useUsageDays,
} from "@/state/machine.ts";
import { elapsed, runState } from "@/state/run-state.ts";
import { useShell } from "@/state/shell.ts";
import { useSignIns } from "@/state/sign-ins.ts";
import { MachinePopup } from "./MachinePopup.tsx";
import { PopupHeader, Readout, SEGMENT } from "./Readout.tsx";
import { TokensPopup } from "./TokensPopup.tsx";
import { NeedsYouPopup, RunningPopup } from "./WorkPopups.tsx";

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
  const days = useUsageDays();
  // Only what is nearly used up or out; the rest is on the Usage page.
  const switchAt = useSwitchAt();
  const tight = useSubscriptions().filter(
    (item) => (fullest(item) ?? 0) >= switchAt,
  );
  const conversations = workspace?.conversations ?? [];
  const running = conversations.filter(
    (item) => runState(item, false).kind === "working",
  );
  const needsYou = useNeedsYou(workspace);
  const signIns = useSignIns();
  const parked = conversations.filter(
    (item) => item.archived !== true && runState(item, false).kind === "parked",
  );
  // Core checks for an update every few hours; this reads its last answer now and then.
  const updates = useFetched<UpdateCheck>(
    "/api/about/updates",
    60 * 1000,
    // Another version may be there after a restart.
    status,
  );
  const update = updates.value;
  const trial = useTrial(update, updates.reload);
  const newer = useUpdate(update, updates.reload);
  return (
    <footer
      // The same solid surface as the rail, so the two frame the page together; a hairline marks where they meet it.
      // It never widens the page: on a narrow screen it clips what does not fit, and the machine's load, the least
      // urgent fact, is left to the Activity screen.
      className="flex h-7 min-w-0 shrink-0 items-center gap-0.5 overflow-hidden border-border/70 border-t bg-sidebar px-2 text-xs text-muted-foreground"
    >
      {status === "live" ? null : (
        <span role="status" className="flex items-center gap-1.5 px-1.5">
          <StatusDot
            tone={CONNECTION[status].tone}
            pulse={CONNECTION[status].pulse === true}
          />
          <span className="text-foreground">
            {machine?.hostname ?? "This computer"}
          </span>
          {CONNECTION[status].label}
        </span>
      )}
      {running.length === 0 ? null : (
        <Readout
          title="Running"
          onClick={() => shell.selectActivity("activity")}
          popup={(close) => (
            <RunningPopup
              running={running}
              workspace={workspace}
              onOpen={(id) => {
                close();
                onOpen?.(id);
              }}
            />
          )}
        >
          <StatusIcon status="working" dot />
          {running.length} running
        </Readout>
      )}
      {/* Home names them itself, under its message box. */}
      {needsYou.length === 0 || shell.activity === "home" ? null : (
        <Readout
          title="Needs you"
          className="text-foreground"
          onClick={() => shell.selectActivity("inbox")}
          popup={(close) => (
            <NeedsYouPopup
              entries={needsYou}
              onInbox={() => {
                close();
                shell.selectActivity("inbox");
              }}
            />
          )}
        >
          <StatusIcon status="waiting" dot />
          {needsYou.length} need{needsYou.length === 1 ? "s" : ""} you
        </Readout>
      )}
      {signIns.length === 0 ? null : (
        <Segment
          className="text-warning"
          hint={signIns.map((one) => shortClient(one)).join(", ")}
          onClick={() => shell.openPreferences("advanced")}
        >
          <KeyRoundIcon className="size-3" />
          {signIns.length === 1
            ? "New sign-in"
            : `${signIns.length} new sign-ins`}
        </Segment>
      )}
      {parked.length === 0 ? null : (
        <Segment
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
        <Segment onClick={() => shell.selectActivity("studios")}>
          <LayoutGridIcon className="size-3" />
          {studio}
        </Segment>
      )}
      <div className="flex-1" />
      {trial.dialog}
      {newer.dialog}
      {update?.trial !== undefined ? (
        <Readout
          title="Trial"
          align="end"
          className="text-foreground"
          onClick={() => shell.openPreferences("about")}
          popup={() => (
            <div className="flex flex-col gap-2">
              <PopupHeader
                title={`Trying ${update.trial?.commit}`}
                aside={elapsed(
                  Date.now() - Date.parse(update.trial?.startedAt ?? ""),
                )}
              />
              <p className="line-clamp-2 text-muted-foreground">
                {update.trial?.subject}
              </p>
              {trial.problem === undefined ? null : (
                <ErrorLine>{trial.problem}</ErrorLine>
              )}
              <div className="flex justify-end">{trial.buttons}</div>
            </div>
          )}
        >
          <FlaskConicalIcon
            className={cn("size-3", update.running === true && "animate-pulse")}
          />
          {update.running === true ? "Going back" : "Trial"}
        </Readout>
      ) : update?.status === "behind" || update?.running === true ? (
        <Readout
          title="Update"
          align="end"
          className="text-foreground"
          onClick={() => shell.openPreferences("about")}
          popup={() => (
            <div className="flex flex-col gap-2">
              <PopupHeader
                title={update.running === true ? "Updating" : newerText(update)}
              />
              <p className="text-muted-foreground">
                It is tried first. Then Workstation restarts, once running
                answers have ended.
              </p>
              {newer.problem === undefined ? null : (
                <ErrorLine>{newer.problem}</ErrorLine>
              )}
              <div className="flex justify-end">{newer.buttons}</div>
            </div>
          )}
        >
          <ArrowUpCircleIcon
            className={cn("size-3", update.running === true && "animate-pulse")}
          />
          {update.running === true ? "Updating" : "Update"}
        </Readout>
      ) : null}
      {tight.map((item) => (
        <Segment
          key={item.provider}
          hint={
            item.standIn === undefined
              ? undefined
              : `Work goes to ${item.standIn}`
          }
          className="text-warning"
          onClick={() => shell.selectActivity("usage")}
        >
          {item.name}{" "}
          {item.out === undefined
            ? `${Math.max(0, Math.round(100 - (fullest(item) ?? 0)))}% left`
            : "at its limit"}
        </Segment>
      ))}
      {days === undefined ? null : (
        <Readout
          title="Tokens"
          align="end"
          onClick={() => shell.selectActivity("usage")}
          popup={() => <TokensPopup days={days} />}
        >
          {compactTokens(days.at(-1)?.tokens ?? 0)} today
        </Readout>
      )}
      {machine === undefined ? null : (
        <Readout
          title="Machine load"
          align="end"
          className="max-sm:hidden"
          onClick={() => shell.selectActivity("activity")}
          popup={() => <MachinePopup machine={machine} />}
        >
          <span className={cn(machine.cpu >= CPU_BUSY && "text-warning")}>
            CPU {machine.cpu}%
          </span>
          <span className="text-muted-foreground/50">·</span>
          RAM {gigabytes(machine.memoryUsed)}
        </Readout>
      )}
    </footer>
  );
}

/** One fact: a button that opens the screen behind it. */
function Segment({
  hint,
  onClick,
  className,
  children,
}: {
  /** A fact its words leave out. */
  hint?: string | undefined;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Hint
      label={hint}
      render={
        <button
          type="button"
          onClick={onClick}
          className={cn(SEGMENT, className)}
        />
      }
    >
      {children}
    </Hint>
  );
}
