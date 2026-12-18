// The status bar, on every screen: facts, left to right, and each opens the screen that explains it. The machine and
// whether it answers; how many agents are running; how many things need you; the open studio; this thread's model and
// thinking; how full its context is; tokens spent; the machine's load; and Athena, at the far right. It changes with
// what matters: a quiet machine says "Nothing running". Over Home's scene it turns translucent. No view toggles: the
// panes are opened from where they belong (the toolbox from the thread's bar, the terminal from the toolbox).
import type { UsageSummary, Workspace } from "@workstation/protocol";
import { cn, Kbd } from "@workstation/ui";
import { LayoutGridIcon, LoaderCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCommands, useShortcut } from "@/commands/CommandProvider.tsx";
import { selectActivityTab } from "@/features/activity/ActivityPage.tsx";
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
}: {
  status: Status;
  busy: boolean;
  workspace?: Workspace | undefined;
  /** The open conversation, for its model and context. */
  conversationId?: number | undefined;
  usage?: UsageSummary | undefined;
  /** The open studio's name, while one is on screen. */
  studio?: string | undefined;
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
  const conversation = conversations.find((item) => item.id === conversationId);
  const names = useModelNames(
    conversation === undefined
      ? []
      : [[conversation.model.provider, conversation.model.provider]],
  );
  const scene = shell.activity === "home" && shell.preferencesTab === undefined;
  const connected = status === "live";
  const profile = workspace?.profile;
  return (
    <footer
      className={cn(
        "flex h-7 shrink-0 items-center gap-0.5 px-2 text-xs text-muted-foreground",
        scene ? "bg-background/35 backdrop-blur-md" : "bg-sidebar",
      )}
    >
      <Segment
        label={`${machine?.hostname ?? "This computer"}: ${connected ? "connected" : status}`}
        onClick={() => shell.selectActivity("activity")}
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            connected ? "bg-success" : "bg-destructive",
          )}
        />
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
            <LoaderCircleIcon className="size-3 animate-spin text-info" />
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
          <span className="size-1.5 rounded-full bg-warning" />
          {needsYou} need{needsYou === 1 ? "s" : ""} you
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
          onClick={() => {
            selectActivityTab("usage");
            shell.selectActivity("activity");
          }}
        >
          {compact.format(today.tokens)} today
        </Segment>
      ) : spent === undefined || spent.total.totalTokens === 0 ? null : (
        <Segment
          label="Tokens spent on this machine, all time"
          onClick={() => shell.selectActivity("activity")}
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
        <button
          type="button"
          aria-label={`${profile.name}, floating`}
          aria-pressed={floatOpen}
          title={`${profile.name}${athenaKey === undefined ? "" : ` (${athenaKey})`}`}
          onClick={() => toggleAthenaFloat()}
          className="ml-1 flex h-6 items-center gap-1.5 rounded-md px-1 outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar
            avatar={profile.avatar}
            color={profile.color}
            className="size-4"
          />
          {athenaKey === undefined ? null : (
            <Kbd className="h-4 text-[10px]">{athenaKey}</Kbd>
          )}
        </button>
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
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 tabular-nums outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </button>
  );
}
