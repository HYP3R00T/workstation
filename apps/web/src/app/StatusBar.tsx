// The status bar, on every screen: facts, left to right, and each opens the screen that explains it. The machine and
// whether it answers; how many agents are running; how many things need you; the open studio; this thread's model and
// thinking; how full its context is; tokens spent; the machine's load; and Athena, at the far right. It changes with
// what matters: a quiet machine says "Nothing running". Over Home's scene it turns translucent. No view toggles: the
// panes are opened from where they belong (the toolbox from the thread's bar, the terminal from the toolbox).
import type { UsageSummary, Workspace } from "@workstation/protocol";
import { cn, Hint, Kbd, StatusDot, StatusIcon } from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCommands, useShortcut } from "@/commands/CommandProvider.tsx";
import { toggleAthenaFloat, useAthenaFloat } from "@/features/athena/float.ts";
import type { Status } from "@/features/chat/use-conversation.ts";
import { runState } from "@/features/conversations/run-state.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { useNeedsYouCount } from "@/features/inbox/InboxPage.tsx";
import {
  gigabytes,
  useMachine,
  useUsageDays,
  useUsageTotal,
} from "@/features/machines/use-machine.ts";
import { useModelNames } from "@/features/models/model-names.ts";
import { ThinkingBars } from "@/features/models/ThinkingBars.tsx";
import { ContextMeter } from "@/features/setup/ContextMeter.tsx";
import { useShell } from "./shell.tsx";

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 0,
});

export function StatusBar({
  status,
  busy,
  workspace,
  conversationId,
  usage,
  studio,
  onOpen,
}: {
  status: Status;
  busy: boolean;
  workspace?: Workspace | undefined;
  /** The open conversation, for its model and context. */
  conversationId?: number | undefined;
  usage?: UsageSummary | undefined;
  /** The open studio's name, while one is on screen. */
  studio?: string | undefined;
  /** Opens a conversation: a parked question's, from its count. */
  onOpen?: (id: number) => void;
}) {
  const shell = useShell();
  const { run } = useCommands();
  const machine = useMachine();
  const spent = useUsageTotal();
  const today = useUsageDays()?.at(-1);
  const athenaKey = useShortcut("athena.float");
  const floatOpen = useAthenaFloat();
  const conversations = workspace?.conversations ?? [];
  const running = conversations.filter(
    (item) => runState(item, false).kind === "working",
  ).length;
  const needsYou = useNeedsYouCount(workspace);
  const parked = conversations.filter(
    (item) => item.archived !== true && runState(item, false).kind === "parked",
  );
  const conversation = conversations.find((item) => item.id === conversationId);
  const names = useModelNames(
    conversation === undefined
      ? []
      : [[conversation.model.provider, conversation.model.provider]],
  );
  const connected = status === "live";
  const profile = workspace?.profile;
  return (
    <footer
      // The same solid surface as the rail, so the two frame the page together; a hairline marks where they meet it.
      className="flex h-7 shrink-0 items-center gap-0.5 border-border/70 border-t bg-sidebar px-2 text-xs text-muted-foreground"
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
      {conversation === undefined || !shell.conversationPanes ? null : (
        <>
          <Segment
            label="Model and thinking"
            onClick={() => run("models.select")}
          >
            <span className="max-w-40 truncate">
              {names[
                `${conversation.model.provider}/${conversation.model.modelId}`
              ] ?? conversation.model.modelId}
            </span>
            <ThinkingBars
              level={conversation.thinkingLevel}
              levels={conversation.thinkingLevels}
            />
          </Segment>
          <ContextMeter
            conversationId={conversationId}
            busy={busy}
            usage={usage}
          />
        </>
      )}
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
          onClick={() => shell.selectActivity("activity")}
        >
          <span className={cn(machine.cpu >= 85 && "text-warning")}>
            CPU {machine.cpu}%
          </span>
          <span className="text-muted-foreground/50">·</span>
          RAM {gigabytes(machine.memoryUsed)}
        </Segment>
      )}
      {profile === undefined ? null : (
        <Hint
          label={`${profile.name}${athenaKey === undefined ? "" : ` (${athenaKey})`}`}
          render={
            <button
              type="button"
              aria-label={`${profile.name}, floating`}
              aria-pressed={floatOpen}
              onClick={() => toggleAthenaFloat()}
              className="ml-1 flex h-6 items-center gap-1.5 rounded-md px-1 outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          <Avatar
            avatar={profile.avatar}
            color={profile.color}
            className="size-4"
          />
          {athenaKey === undefined ? null : (
            <Kbd className="h-4 text-[10px]">{athenaKey}</Kbd>
          )}
        </Hint>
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
