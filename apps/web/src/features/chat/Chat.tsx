// The conversation: a title row, the transcript with lazy older pages, the answer being written, and the message
// box. The view stays at the newest message while you are there, and offers a jump back when you scroll away.
import type { Item, Live, Text, Workspace } from "@workstation/protocol";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  BrainIcon,
  ChevronRightIcon,
  CircleAlertIcon,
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
import { Bubble, BubbleContent } from "@/components/ui/bubble.tsx";
import { Button } from "@/components/ui/button.tsx";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block.tsx";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace.tsx";
import { placeOf } from "@/features/conversations/workspace.ts";
import { Composer } from "./Composer.tsx";
import { Markdown } from "./Markdown.tsx";
import type { Outgoing, useConversation } from "./use-conversation.ts";

type Conversation = ReturnType<typeof useConversation>;

function sectionCount(workspace: Workspace | undefined, projectId: string) {
  return (
    workspace?.sections.filter((section) => section.projectId === projectId)
      .length ?? 0
  );
}

export function Chat({
  conversation,
  composerControls,
  header = true,
  draft,
  empty: emptyView,
  placeholder,
}: {
  conversation: Conversation;
  /** The model, thinking level and so on, shown under the message box. */
  composerControls?: ReactNode;
  /** The title row; a window that has its own leaves it out. */
  header?: boolean;
  /** A conversation not started yet: where it will go, and what sending its first message does. */
  draft?: {
    title: ReactNode;
    start: (text: string) => Promise<string | undefined>;
  };
  /** Shown while the conversation has no messages. */
  empty?: ReactNode;
  /** The message box's prompt. */
  placeholder?: string;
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
  const place = placeOf(conversation.workspace, conversation.conversationId);
  const [starting, setStarting] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const loading =
    draft === undefined && status === "connecting" && items.length === 0;
  const empty =
    !loading &&
    items.length === 0 &&
    outbox.length === 0 &&
    !live.busy &&
    starting === undefined;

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
      {!header ? null : draft !== undefined ? (
        <header className="flex h-11 shrink-0 items-center gap-2 px-4">
          <h1 className="truncate text-sm font-medium">{draft.title}</h1>
        </header>
      ) : (
        <header className="flex h-11 shrink-0 items-center gap-2 px-4">
          {place.project === undefined ? null : (
            <>
              <span className="truncate text-sm text-muted-foreground">
                {place.project.name}
              </span>
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/60" />
            </>
          )}
          {place.section === undefined ||
          (place.project !== undefined &&
            sectionCount(conversation.workspace, place.project.id) <
              2) ? null : (
            <>
              <span className="truncate text-sm text-muted-foreground">
                {place.section.name}
              </span>
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/60" />
            </>
          )}
          <h1 className="truncate text-sm font-medium">
            {place.conversation?.title ?? "Conversation"}
          </h1>
        </header>
      )}
      {status === "offline" ? (
        <div
          role="alert"
          className="flex items-center gap-2 bg-destructive/10 px-4 py-2 text-xs text-destructive"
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
                    <Spinner className="size-3.5" />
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
            {empty ? (emptyView ?? <EmptyConversation />) : null}
            {items.map((item) => (
              <ItemView key={item.id} item={item} loadFull={loadFull} />
            ))}
            <LiveView live={live} text={text} />
            {outbox.map((message) => (
              <Pending key={message.clientId} message={message} />
            ))}
            {starting === undefined || outbox.length > 0 ? null : (
              <Pending
                message={{
                  conversationId: 0,
                  clientId: "starting",
                  text: starting,
                  state: "sending",
                }}
              />
            )}
            {problem === undefined ? null : (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
          </div>
        </div>
        {awayFromEnd ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toEnd(true)}
            className="absolute bottom-4 left-1/2 z-10 h-8 -translate-x-1/2 gap-1.5 rounded-full bg-secondary px-3.5 text-secondary-foreground shadow-[0_4px_16px_rgb(0_0_0/0.35)] ring-1 ring-foreground/15 hover:bg-accent hover:text-accent-foreground"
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
          if (draft === undefined) return send(message);
          setStarting(message);
          setProblem(undefined);
          void draft.start(message).then((failed) => {
            setStarting(undefined);
            setProblem(failed);
          });
        }}
        onStop={stop}
        controls={composerControls}
        {...(placeholder === undefined ? {} : { placeholder })}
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
    <div className="flex flex-col items-center gap-3 py-24 text-center">
      <h2 className="text-xl font-medium">What shall we work on?</h2>
    </div>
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
            // Some models send an empty thinking block even when they did not reason: show nothing for it.
            if (block.type === "thinking")
              return block.text.text.trim() === "" ? null : (
                <Thinking key={key} text={block.text.text} />
              );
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
  return (
    <Message>
      <MessageContent className="gap-3 text-[15px]">{children}</MessageContent>
    </Message>
  );
}

function UserMessage({ text, note }: { text: string; note?: string }) {
  return (
    <Message align="end" className="flex-col items-end gap-1">
      <Bubble
        variant="secondary"
        align="end"
        // A soft tint of the accent, mixed into the background, as your own messages' colour.
        className="max-w-[85%] *:data-[slot=bubble-content]:bg-[color-mix(in_oklab,var(--primary)_18%,var(--background))] *:data-[slot=bubble-content]:text-foreground"
      >
        <BubbleContent className="rounded-2xl px-4 py-2.5 text-[15px] whitespace-pre-wrap">
          {text}
        </BubbleContent>
      </Bubble>
      {note !== undefined ? <MessageFooter>{note}</MessageFooter> : null}
    </Message>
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

/** The trace's content, without its guide line: grouping comes from the indent alone. */
const TRACE_BODY = "border-l-0 pl-6 ml-0";

function Thinking({ text }: { text: string }) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>Thought</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent
          className={`${TRACE_BODY} text-sm whitespace-pre-wrap`}
        >
          {text}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/** A tool call as a line in the agent's trace: what ran and how it went, opening to its arguments or output. */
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
  const line = (
    <TraceLine
      status={running ? "running" : failed ? "error" : undefined}
      className="text-xs"
    >
      <TraceIcon>
        {running ? (
          <Spinner className="size-3.5" />
        ) : failed ? (
          <CircleAlertIcon className="size-3.5" />
        ) : (
          <WrenchIcon className="size-3.5" />
        )}
      </TraceIcon>
      <TraceTitle className="font-mono font-medium">{title}</TraceTitle>
      <TraceDescription>{state}</TraceDescription>
    </TraceLine>
  );
  if (body === undefined || body === "") return <Trace>{line}</Trace>;
  return (
    <Trace>
      <TraceCollapsible defaultOpen={running || failed}>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={TRACE_BODY}>
          <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
            <CodeBlockContent wrap className="max-h-80 text-xs">
              {body}
            </CodeBlockContent>
          </CodeBlock>
          {more}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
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
          : "flex items-start gap-1.5 text-xs text-warning"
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
    <Button variant="link" size="xs" onClick={onMore} className="mx-1 mb-1">
      Show all {text.length.toLocaleString()} characters
    </Button>
  );
}

function TypingDots() {
  return (
    <span role="status" className="shimmer text-sm text-muted-foreground">
      Thinking…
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
