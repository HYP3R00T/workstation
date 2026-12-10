// The conversation: a title row, the transcript with lazy older pages, the answer being written, and the message
// box. The view stays at the newest message while you are there, and offers a jump back when you scroll away.
import type { Item, Live, Text } from "@workstation/protocol";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  SparklesIcon,
  WrenchIcon,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { STATUS } from "@/components/StatusDot.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Composer } from "./Composer.tsx";
import { Markdown } from "./Markdown.tsx";
import type { Outgoing, useConversation } from "./use-conversation.ts";

type Conversation = ReturnType<typeof useConversation>;

export function Chat({
  conversation,
  composerControls,
}: {
  conversation: Conversation;
  /** The model, thinking level and so on, shown under the message box. */
  composerControls?: ReactNode;
}) {
  const {
    status,
    items,
    before,
    loadingOlder,
    live,
    text,
    outbox,
    loadOlder,
    loadFull,
    send,
    stop,
  } = conversation;
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const heightBeforeOlder = useRef<number | undefined>(undefined);
  const oldestId = items[0]?.id;
  const loading = status === "connecting" && items.length === 0;
  const empty =
    !loading && items.length === 0 && outbox.length === 0 && !live.busy;

  const toEnd = (smooth: boolean) => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTo({
      top: element.scrollHeight,
      behavior: smooth ? "smooth" : "instant",
    });
  };

  // Stay at the bottom while the user is there; keep the view still when older messages are added above it.
  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    pinned.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    setAwayFromEnd(!pinned.current);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the content changes size.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (heightBeforeOlder.current !== undefined) {
      element.scrollTop += element.scrollHeight - heightBeforeOlder.current;
      heightBeforeOlder.current = undefined;
    } else if (pinned.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [items, text, live, outbox]);

  // Load the next older page when the top of the list scrolls into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: observe again once the oldest item changes.
  useEffect(() => {
    const target = top.current;
    if (!target || before === undefined) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        heightBeforeOlder.current = scroller.current?.scrollHeight;
        void loadOlder();
      },
      { root: scroller.current },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [before, oldestId, loadOlder]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
        <span className="truncate text-sm text-muted-foreground">General</span>
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/60" />
        <h1 className="truncate text-sm font-medium">Main conversation</h1>
      </header>
      {status === "offline" ? (
        <div
          role="alert"
          className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-xs text-destructive"
        >
          <AlertTriangleIcon className="size-3.5" />
          {STATUS.offline.label} Messages you write wait and are sent when it is
          back.
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          className="h-full overflow-y-auto"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 pt-6 pb-10">
            <div
              ref={top}
              className="text-center text-xs text-muted-foreground"
            >
              {before !== undefined ? (
                loadingOlder ? (
                  <span className="inline-flex items-center gap-1.5">
                    <LoaderCircleIcon className="size-3.5 animate-spin" />
                    Loading older messages
                  </span>
                ) : (
                  "Scroll up for older messages"
                )
              ) : null}
              {before === undefined && items.length > 0
                ? "Start of the conversation"
                : null}
            </div>
            {loading ? <LoadingTranscript /> : null}
            {empty ? <EmptyConversation /> : null}
            {items.map((item) => (
              <ItemView key={item.id} item={item} loadFull={loadFull} />
            ))}
            <LiveView live={live} text={text} />
            {outbox.map((message) => (
              <Pending key={message.clientId} message={message} />
            ))}
          </div>
        </div>
        {awayFromEnd ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => toEnd(true)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-md"
          >
            <ArrowDownIcon />
            Latest
          </Button>
        ) : null}
      </div>
      <Composer
        busy={live.busy}
        onSend={(message) => {
          pinned.current = true;
          send(message);
        }}
        onStop={stop}
        controls={composerControls}
      />
    </div>
  );
}

function LoadingTranscript() {
  return (
    <div
      role="status"
      aria-label="Loading the conversation"
      className="flex flex-col gap-6"
    >
      <Skeleton className="ml-auto h-9 w-2/5 rounded-2xl" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  );
}

function EmptyConversation() {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <span className="grid size-11 place-items-center rounded-xl border bg-muted/50">
        <SparklesIcon className="size-5 text-muted-foreground" />
      </span>
      <div>
        <h2 className="text-base font-medium">Start the conversation</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          Write a message below. Type <Code>/</Code> for commands, such as{" "}
          <Code>/model</Code> to choose who answers.
        </p>
      </div>
    </div>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
      {children}
    </code>
  );
}

function ItemView({
  item,
  loadFull,
}: {
  item: Item;
  loadFull: (id: number) => Promise<void>;
}) {
  switch (item.kind) {
    case "user":
      return <UserMessage text={item.text.text} />;
    case "assistant":
      return (
        <AgentMessage>
          {item.blocks.map((block, index) => {
            const key = `${item.id}-${index}`;
            if (block.type === "text")
              return (
                <div key={key}>
                  <Markdown text={block.text.text} />
                  <More text={block.text} onMore={() => loadFull(item.id)} />
                </div>
              );
            if (block.type === "thinking") {
              return <Thinking key={key} text={block.text.text} />;
            }
            return (
              <ToolCard
                key={key}
                title={block.name}
                state="Called"
                body={block.arguments.text}
              />
            );
          })}
          {item.stopReason === "aborted" ? (
            <Notice tone="warning">This answer was stopped.</Notice>
          ) : null}
          {item.error !== undefined ? (
            <Notice tone="error">{item.error}</Notice>
          ) : null}
        </AgentMessage>
      );
    case "toolResult":
      return (
        <AgentMessage>
          <ToolCard
            title={item.name}
            state={item.isError ? "Failed" : "Output"}
            failed={item.isError}
            body={item.output.text}
            more={<More text={item.output} onMore={() => loadFull(item.id)} />}
          />
        </AgentMessage>
      );
    case "note":
      return (
        <p className="text-center text-xs text-muted-foreground">{item.text}</p>
      );
  }
}

function AgentMessage({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3">{children}</div>;
}

function UserMessage({ text, note }: { text: string; note?: string }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-secondary-foreground">
        {text}
      </p>
      {note !== undefined ? (
        <span className="text-xs text-muted-foreground">{note}</span>
      ) : null}
    </div>
  );
}

function Pending({ message }: { message: Outgoing }) {
  return (
    <UserMessage
      text={message.text}
      note={message.state === "sending" ? "Sending…" : "Sent"}
    />
  );
}

function Thinking({ text }: { text: string }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
        Thought
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="mt-1.5 border-l-2 pl-3 text-sm whitespace-pre-wrap text-muted-foreground italic">
          {text}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

function ToolCard({
  title,
  state,
  body,
  failed = false,
  running = false,
  more,
}: {
  title: string;
  state: string;
  body: string | undefined;
  failed?: boolean;
  running?: boolean;
  more?: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={running || failed}>
      <div className="overflow-hidden rounded-lg border bg-muted/30 text-xs">
        <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/60">
          {running ? (
            <LoaderCircleIcon className="size-3.5 animate-spin text-muted-foreground" />
          ) : failed ? (
            <CircleAlertIcon className="size-3.5 text-destructive" />
          ) : (
            <WrenchIcon className="size-3.5 text-muted-foreground" />
          )}
          <span className="font-mono font-medium">{title}</span>
          <span className="text-muted-foreground">{state}</span>
          <ChevronRightIcon className="ml-auto size-3.5 text-muted-foreground transition-transform group-data-panel-open:rotate-90" />
        </CollapsibleTrigger>
        {body !== undefined && body !== "" ? (
          <CollapsibleContent>
            <pre className="max-h-80 overflow-auto border-t px-3 py-2 font-mono leading-relaxed whitespace-pre-wrap text-muted-foreground">
              {body}
            </pre>
            {more}
          </CollapsibleContent>
        ) : null}
      </div>
    </Collapsible>
  );
}

function Notice({
  tone,
  children,
}: {
  tone: "warning" | "error";
  children: ReactNode;
}) {
  return (
    <p
      className={
        tone === "error"
          ? "flex items-start gap-1.5 rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive"
          : "flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"
      }
    >
      <AlertTriangleIcon className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function More({ text, onMore }: { text: Text; onMore: () => void }) {
  if (!text.truncated) return null;
  return (
    <button
      type="button"
      onClick={onMore}
      className="w-full border-t px-3 py-1.5 text-left text-xs font-medium text-primary hover:underline"
    >
      Show all {text.length.toLocaleString()} characters
    </button>
  );
}

function TypingDots() {
  return (
    <span
      role="status"
      aria-label="The agent is thinking"
      className="flex h-6 items-center gap-1"
    >
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

function LiveView({
  live,
  text,
}: {
  live: Live;
  text: { generation: string; text: string } | undefined;
}) {
  const [now, setNow] = useState(Date.now());
  const retryAt = live.generation?.retryAt;
  useEffect(() => {
    if (retryAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [retryAt]);

  return (
    <>
      {live.tools.length > 0 ? (
        <AgentMessage>
          {live.tools.map((tool) => (
            <ToolCard
              key={tool.callId}
              title={tool.name}
              state={tool.status}
              running={tool.status === "running"}
              body={
                tool.output === undefined
                  ? undefined
                  : `${tool.output.truncated ? "…" : ""}${tool.output.text}`
              }
            />
          ))}
        </AgentMessage>
      ) : null}
      {live.generation !== undefined ? (
        <AgentMessage>
          {text !== undefined && text.text.length > 0 ? (
            <div className="streaming">
              <Markdown text={text.text} />
            </div>
          ) : (
            <TypingDots />
          )}
          {retryAt !== undefined ? (
            <Notice tone="warning">
              {live.generation.retryError} Retrying in{" "}
              {Math.max(0, Math.ceil((retryAt - now) / 1000))} s.
            </Notice>
          ) : null}
        </AgentMessage>
      ) : null}
      {live.queued.map((queued) => (
        <UserMessage
          key={queued.submissionId}
          text={queued.text}
          note="Queued"
        />
      ))}
      {live.failure !== undefined &&
      live.failure.reason !== "aborted" &&
      !live.busy ? (
        <Notice tone="error">
          The last answer failed ({live.failure.reason}
          {live.failure.detail !== undefined ? `: ${live.failure.detail}` : ""}
          ).
        </Notice>
      ) : null}
    </>
  );
}
