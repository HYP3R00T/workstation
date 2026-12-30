// The status bar, on every screen: facts about the machine, left to right, and each opens the screen that explains it.
// On the left what works here, agents and systems, in the middle what is on screen, on the right what is measured.
// Whether agents run without protection; what agents run on, with the menu that changes it; how many agents are running; how many things need you; tokens spent; the machine's load; the notifications not cleared yet. The machine
// is named only while it does not answer. In the middle is git, of the conversation in view: here it stays on screen also
// while a studio covers the chat. That conversation's model and context sit by its message box. A count shows only while there is something to count.
import type { Workspace } from "@workstation/protocol";
import { cn, Hint, Spinner, StatusDot, StatusIcon } from "@workstation/ui";
import { KeyRoundIcon, ShieldAlertIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { STATUS as CONNECTION } from "@/components/status.ts";
import { UnfencedHelp, useUnfenced } from "@/components/Unfenced.tsx";
import { useNeedsYou } from "@/features/pages/inbox/inbox-entries.ts";
import { shortClient } from "@/features/settings/account/format.ts";
import {
  UPDATING,
  useUpdate,
  useUpdateCheck,
} from "@/features/settings/preferences/system/use-update.tsx";
import { runState } from "@/state/conversations/run-state.ts";
import type { Status } from "@/state/core/connection.ts";
import {
  CPU_BUSY,
  compactTokens,
  fullest,
  gigabytes,
  useMachine,
  useOtherSubscriptions,
  useSwitchAt,
  useUsageDays,
} from "@/state/core/machine.ts";
import { useSignIns } from "@/state/core/sign-ins.ts";
import { useShell } from "@/state/window/shell.ts";
import { GitGroup } from "./GitGroup.tsx";
import { MachinePopup } from "./MachinePopup.tsx";
import { ModeMenu } from "./ModeMenu.tsx";
import { useMiddle } from "./middle.ts";
import { Notices } from "./Notices.tsx";
import { PopupHeader, Readout, SEGMENT } from "./Readout.tsx";
import { TokensPopup } from "./TokensPopup.tsx";
import { NeedsYouPopup, RunningPopup } from "./WorkPopups.tsx";

export function StatusBar({
  status,
  workspace,
  onOpen,
}: {
  status: Status;
  workspace?: Workspace | undefined;
  /** Opens a conversation: a parked question's, from its count. */
  onOpen?: (id: number) => void;
}) {
  const shell = useShell();
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const room = useMiddle(left, right);
  const machine = useMachine();
  const days = useUsageDays();
  // Only what is nearly used up or out; the rest is on the Usage page.
  const switchAt = useSwitchAt();
  const tight = useOtherSubscriptions().filter(
    (item) => (fullest(item) ?? 0) >= switchAt,
  );
  const conversations = workspace?.conversations ?? [];
  const running = conversations.filter(
    (item) =>
      runState(item, false).kind === "working" || item.helpers !== undefined,
  );
  const needsYou = useNeedsYou(workspace);
  const signIns = useSignIns();
  const unfenced = useUnfenced(status);
  const parked = conversations.filter(
    (item) => item.archived !== true && runState(item, false).kind === "parked",
  );
  // Core checks for an update every few hours; this reads its last answer now and then.
  // Another version may be there after a restart.
  const updates = useUpdateCheck(status);
  const update = updates.value;
  const newer = useUpdate(update, updates.reload);
  return (
    <footer
      // The same solid surface as the rail, so the two frame the page together.
      // It never widens the page: on a narrow screen it clips what does not fit, and the machine's load, the least
      // urgent fact, is left to the Activity screen.
      className="relative flex h-7 min-w-0 shrink-0 items-center justify-between overflow-hidden bg-sidebar px-2 text-xs text-muted-foreground"
    >
      <div ref={left} className="flex shrink-0 items-center gap-0.5">
        {/* Core is away for a moment during an update, which has its own entry. */}
        {status === "live" ||
        (updates.running && status !== "signed-out") ? null : (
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
        {unfenced === undefined ? null : (
          <Readout
            title="Agents run without protection"
            className="text-warning"
            onClick={() => shell.openPreferences("system")}
            popup={() => (
              <div className="flex flex-col gap-2">
                <PopupHeader title="Agents run without protection" />
                <UnfencedHelp help={unfenced} />
              </div>
            )}
          >
            <ShieldAlertIcon className="size-3" />
            No protection
          </Readout>
        )}
        <ModeMenu />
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
            onClick={() => shell.openPreferences("connect")}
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
        {update?.running === true ? (
          <Readout
            title="Update"
            className="text-foreground"
            onClick={() => shell.openPreferences("system")}
            popup={() => (
              <div className="flex flex-col gap-2">
                <PopupHeader
                  title={
                    update.latest === undefined
                      ? "Updating"
                      : `Updating to ${update.latest}`
                  }
                />
                <p className="text-muted-foreground">{UPDATING}</p>
              </div>
            )}
          >
            <Spinner className="size-3" />
            Updating
          </Readout>
        ) : null}
      </div>
      <GitGroup room={room} />
      <div ref={right} className="flex shrink-0 items-center gap-0.5">
        {newer.dialog}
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
              ? `${Math.min(100, Math.round(fullest(item) ?? 0))}% used`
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
        <Notices update={update} newer={newer} onOpen={onOpen} />
      </div>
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
