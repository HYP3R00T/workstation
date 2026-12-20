// The conversation: a title row, the transcript with lazy older pages, the answer being written, and the message
// box. The view stays at the newest message while you are there, and offers a jump back when you scroll away.
// Durable's controls sit where they apply: Edit on your messages, Copy and Branch under the agent's answers, waiting
// messages with Withdraw just above the message box, Stop, Steer, Queue and Continue as the box's main button, /compact,
// /reset and /continue in the box, and a card for each question the agent waits on.
import type {
  AskAnswer,
  ImageAttachment,
  Item,
  Live,
  Provenance,
  Text,
  Workspace,
} from "@workstation/protocol";
import {
  Bubble,
  BubbleContent,
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  Hint,
  IconButton,
  Message,
  MessageContent,
  MessageFooter,
  Skeleton,
  Spinner,
  StatusIcon,
  Textarea,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  BrainIcon,
  CheckIcon,
  CopyIcon,
  CornerDownRightIcon,
  FileDiffIcon,
  GitBranchIcon,
  ListPlusIcon,
  ListTreeIcon,
  MessageSquareIcon,
  PencilIcon,
  ScrollTextIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useShell } from "@/app/shell.tsx";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { Logo } from "@/components/Logo.tsx";
import { STATUS } from "@/components/status.ts";
import { AgentChips } from "@/features/agents/AgentChips.tsx";
import { loadedSkills } from "@/features/agents/loaded-skills.ts";
import { useActiveAgent, useAgents } from "@/features/agents/use-agents.ts";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { placeOf, workspaceApi } from "@/features/conversations/workspace.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { FilesContext } from "@/features/files/viewer.tsx";
import { type Output, outputsOf } from "@/features/panel/outputs.ts";
import { openToolbox } from "@/features/panel/Toolbox.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { useSkills } from "@/features/setup/use-skills.ts";
import { openSide } from "@/features/tabs/tabs.ts";
import { call } from "@/lib/api.ts";
import { AskCard } from "./AskCard.tsx";
import { Composer } from "./Composer.tsx";
import { ErrorGroupRow } from "./ErrorGroupRow.tsx";
import { answeredAfter, type ErrorEntry, groupErrors } from "./error-groups.ts";
import { Markdown } from "./Markdown.tsx";
import { MessageFrom } from "./MessageFrom.tsx";
import {
  MarkedText,
  SkillNamesProvider,
  useAgentNames,
  useSkillNames,
} from "./mentions.tsx";
import { TaskCard } from "./TaskCard.tsx";
import { TitleControls } from "./TitleControls.tsx";
import { isCardStep, type ToolStep, ToolSteps } from "./ToolSteps.tsx";
import type { Outgoing, useConversation } from "./use-conversation.ts";
import { WorkerTray } from "./WorkerTray.tsx";
import { foldWork } from "./work-groups.ts";

type Conversation = ReturnType<typeof useConversation>;

function sectionCount(workspace: Workspace | undefined, projectId: string) {
  return (
    workspace?.sections.filter((section) => section.projectId === projectId)
      .length ?? 0
  );
}

/** Every page's title bar: one height, a line under it, its icon and title, and its controls at the right end. */
const TITLE_BAR = "flex h-11 shrink-0 items-center gap-2 px-4";

export function Chat({
  conversation,
  composerControls,
  header = true,
  draft,
  empty: emptyView,
  placeholder,
  onOpen,
}: {
  conversation: Conversation;
  /** The model, thinking level and so on, shown under the message box. */
  composerControls?: ReactNode;
  /** The title row; a window that has its own leaves it out. */
  header?: boolean;
  /** A conversation not started yet: where it will go, and what sending its first message does. */
  draft?: {
    title: ReactNode;
    /** The project it will go in, whose skills and folder `$` and `@` use. */
    projectId?: string | undefined;
    /** Shown above the message box: where the conversation will go. */
    context?: ReactNode;
    start: (
      text: string,
      images?: readonly ImageAttachment[],
    ) => Promise<string | undefined>;
  };
  /** Shown while the conversation has no messages. */
  empty?: ReactNode;
  /** The message box's prompt. */
  placeholder?: string;
  /**
   * Opens another conversation, such as a fork or an edit made here. Given only to the main conversation view, which
   * also owns the /compact, /reset and /continue commands.
   */
  onOpen?: (id: number) => void;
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
  const [problem, setProblem] = useState<string>();
  /** Messages sent here since it opened: each clears the worker tray's finished chips. */
  const [sent, setSent] = useState(0);
  const report = (outcome: Promise<string | undefined>) => {
    setProblem(undefined);
    void outcome.then(setProblem);
  };
  // A coordinator's messages are neither edited nor forked: a fork would have nowhere sensible to open.
  const canBranch =
    onOpen !== undefined &&
    placeOf(conversation.workspace, conversation.conversationId).conversation
      ?.coordinatorOf === undefined;
  // A worker's first message is the task its coordinator handed over: a card, not a bubble.
  const isWorker =
    placeOf(conversation.workspace, conversation.conversationId).conversation
      ?.workerOf !== undefined;
  const branch = (at: number, edited?: string) => {
    if (onOpen === undefined || !canBranch) return;
    setProblem(undefined);
    void conversation.fork(at, edited).then((result) => {
      if ("error" in result) setProblem(result.error);
      else onOpen(result.id);
    });
  };
  // A side chat about this conversation opens beside it, so the work here goes on undisturbed.
  const sideChat = () => {
    setProblem(undefined);
    void conversation.fork("side").then((result) => {
      if ("error" in result) setProblem(result.error);
      else openSide(result.id);
    });
  };
  const controlsRef = useRef(conversation);
  controlsRef.current = conversation;
  const commands = useMemo<Command[]>(
    () =>
      onOpen === undefined
        ? []
        : [
            {
              id: "conversation.compact",
              title: "Summarize older messages (compact the context)",
              category: "Conversation",
              slash: ["/compact"],
              run: () => {
                setProblem(undefined);
                void controlsRef.current.compact().then(setProblem);
              },
            },
            {
              id: "conversation.reset",
              title: "Start a new context; the messages stay",
              category: "Conversation",
              slash: ["/reset"],
              run: () => {
                setProblem(undefined);
                void controlsRef.current.reset().then(setProblem);
              },
            },
            {
              id: "conversation.stop",
              title: "Stop the agent",
              category: "Conversation",
              slash: ["/stop"],
              run: () => {
                setProblem(undefined);
                void controlsRef.current.stop().then(setProblem);
              },
            },
            {
              id: "conversation.continue",
              title: "Continue the stopped or failed answer",
              category: "Conversation",
              slash: ["/continue"],
              run: () => {
                setProblem(undefined);
                void controlsRef.current.continueAnswer().then(setProblem);
              },
            },
          ],
    [onOpen],
  );
  useRegisterCommands(commands);
  // The skills `$` offers and marks, and the folder `@` looks in: the conversation's, or a new one's project.
  const projectId = placeOf(conversation.workspace, conversation.conversationId)
    .project?.id;
  const skills = useSkills(
    onOpen !== undefined || draft !== undefined,
    draft === undefined ? projectId : draft.projectId,
  );
  // The agents `#` offers, the one this conversation has become and the skills it has loaded, for the header chips.
  const agentName = placeOf(conversation.workspace, conversation.conversationId)
    .conversation?.agent;
  const agents = useAgents(
    onOpen !== undefined || draft !== undefined,
    draft !== undefined
      ? { project: draft.projectId }
      : { conversation: conversation.conversationId },
    conversation.workspace,
  );
  const activeAgent = useActiveAgent(
    draft === undefined ? conversation.conversationId : undefined,
    agentName,
    conversation.workspace,
  );
  const loaded = useMemo(
    () =>
      loadedSkills(items, new Set(skills.map((skill) => skill.name))).map(
        (name) => ({
          name,
          description:
            skills.find((skill) => skill.name === name)?.description ?? "",
        }),
      ),
    [items, skills],
  );
  const switchAgent = async (name: string | null) => {
    if (conversation.conversationId === undefined) return;
    return call(
      "PUT",
      `/api/conversations/${conversation.conversationId}/agent`,
      { agent: name },
    );
  };
  const pathScope =
    onOpen === undefined && draft === undefined
      ? undefined
      : draft !== undefined
        ? draft.projectId === undefined
          ? undefined
          : `project=${draft.projectId}`
        : conversation.conversationId === undefined
          ? undefined
          : `conversation=${conversation.conversationId}`;
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const heightBeforeOlder = useRef<number | undefined>(undefined);
  const oldestId = items[0]?.id;
  const place = placeOf(conversation.workspace, conversation.conversationId);
  const shell = useShell();
  const conversationId = conversation.conversationId;
  const park = useCallback(
    (parked: boolean) => {
      if (conversationId === undefined) return;
      parkedHere.current = parked ? conversationId : undefined;
      void workspaceApi.updateConversation(conversationId, { parked });
    },
    [conversationId],
  );
  // A parked question opens again when you come back to its conversation: parked on this visit, it stays folded.
  const parkedHere = useRef<number | undefined>(undefined);
  const isParked = place.conversation?.parked === true;
  useEffect(() => {
    if (conversationId === undefined || !isParked) return;
    if (parkedHere.current === conversationId) return;
    void workspaceApi.updateConversation(conversationId, { parked: false });
  }, [conversationId, isParked]);
  /** The coordinator's own conversation is titled with its name and face. */
  const coordinatorProfile =
    conversation.conversationId !== undefined &&
    conversation.workspace?.coordinator === conversation.conversationId
      ? conversation.workspace.profile
      : undefined;
  const [starting, setStarting] = useState<string>();
  const loading =
    draft === undefined && conversation.loading && items.length === 0;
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

  const allTurns = turns(items);
  const lastTurn = allTurns.at(-1);

  return (
    <FilesContext.Provider value={conversation.conversationId}>
      <SkillNamesProvider skills={skills} agents={agents}>
        <div className="flex h-full min-h-0 flex-col">
          {!header ? null : draft !== undefined ? (
            <header className={TITLE_BAR}>
              <SquarePenIcon className="size-4 shrink-0 text-muted-foreground" />
              <h1 className="truncate text-sm font-medium">{draft.title}</h1>
            </header>
          ) : (
            // A container, so a narrow bar drops the project's and section's names before the conversation's title.
            <header className={`@container ${TITLE_BAR}`}>
              {coordinatorProfile !== undefined ? (
                <Avatar
                  avatar={coordinatorProfile.avatar}
                  color={coordinatorProfile.color}
                  className="size-5 shrink-0"
                />
              ) : place.project !== undefined ? (
                <span className="flex shrink-0 [&_svg]:size-4">
                  <ProjectIcon
                    icon={place.project.icon}
                    color={place.project.color}
                  />
                </span>
              ) : (
                <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
              {place.project === undefined ? null : (
                <>
                  {onOpen === undefined ? (
                    <span className="truncate text-sm text-muted-foreground">
                      {place.project.name}
                    </span>
                  ) : (
                    <Hint
                      label="Open the project's overview"
                      render={
                        <button
                          type="button"
                          onClick={() =>
                            place.project !== undefined &&
                            openProjectPage(place.project.id, "overview")
                          }
                          className="truncate rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      }
                    >
                      {place.project.name}
                    </Hint>
                  )}
                  <span className="text-sm text-muted-foreground/60">/</span>
                </>
              )}
              {place.section === undefined ||
              (place.project !== undefined &&
                sectionCount(conversation.workspace, place.project.id) <
                  2) ? null : (
                <>
                  <span className="hidden truncate text-sm text-muted-foreground @2xl:inline">
                    {place.section.name}
                  </span>
                  <span className="hidden text-sm text-muted-foreground/60 @2xl:inline">
                    /
                  </span>
                </>
              )}
              <h1 className="truncate text-sm font-medium">
                {coordinatorProfile?.name ??
                  place.conversation?.title ??
                  "Conversation"}
              </h1>
              <AgentChips
                agent={activeAgent}
                skills={loaded}
                onDrop={() => report(switchAgent(null))}
              />
              <TitleControls
                move={
                  place.section === undefined &&
                  coordinatorProfile === undefined &&
                  place.conversation?.sideOf === undefined &&
                  conversation.workspace !== undefined &&
                  conversation.conversationId !== undefined
                    ? {
                        workspace: conversation.workspace,
                        conversationId: conversation.conversationId,
                      }
                    : undefined
                }
                project={onOpen === undefined ? undefined : place.project}
                onSideChat={
                  canBranch &&
                  items.length > 0 &&
                  place.conversation?.sideOf === undefined
                    ? sideChat
                    : undefined
                }
              />
            </header>
          )}
          {status === "offline" ? (
            <div
              role="alert"
              className="flex items-center gap-2 bg-destructive/10 px-4 py-2 text-xs text-destructive"
            >
              <AlertTriangleIcon className="size-3.5" />
              {STATUS.offline.label} Messages you write wait and are sent when
              it is back.
            </div>
          ) : null}
          <div className="relative min-h-0 flex-1">
            <div
              ref={scroller}
              onScroll={onScroll}
              className="h-full overflow-x-hidden overflow-y-auto"
            >
              <div className="mx-auto flex max-w-3xl min-w-0 flex-col gap-6 px-5 pt-6 pb-10">
                <div
                  ref={top}
                  className="text-center text-xs text-muted-foreground empty:-mb-6 empty:h-0"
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
                </div>
                {loading ? <LoadingTranscript /> : null}
                {empty ? (emptyView ?? <EmptyConversation />) : null}
                {allTurns.map((turn) =>
                  turn.kind === "agent" ? (
                    <Fragment key={turn.items[0]?.id}>
                      <AgentTurn
                        items={turn.items}
                        liveTools={live.tools}
                        {...(turn === lastTurn &&
                        live.failure !== undefined &&
                        !live.busy &&
                        live.failure.reason !== "reset"
                          ? {
                              onRetry: () =>
                                report(conversation.continueAnswer()),
                            }
                          : {})}
                        loadFull={loadFull}
                        {...(!canBranch || live.busy
                          ? {}
                          : { onBranch: branch })}
                      />
                      {turn === lastTurn && live.busy ? null : (
                        <ChangeCard
                          files={outputsOf(turn.items)}
                          onReview={() => openToolbox(shell, "review")}
                        />
                      )}
                    </Fragment>
                  ) : (
                    <ItemView
                      key={turn.item.id}
                      item={turn.item}
                      conversationId={conversation.conversationId}
                      loadFull={loadFull}
                      task={
                        isWorker &&
                        before === undefined &&
                        turn.item.id === items[0]?.id
                      }
                      {...(!canBranch || live.busy ? {} : { onBranch: branch })}
                    />
                  ),
                )}
                <LiveView
                  shown={shownCalls(items)}
                  errorShown={
                    items.findLast((item) => item.kind === "assistant")
                      ?.error !== undefined
                  }
                  live={live}
                  text={text}
                  onAnswer={conversation.answer}
                  parked={place.conversation?.parked === true}
                  {...(conversation.conversationId === undefined
                    ? {}
                    : { onPark: park })}
                />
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
              // Floating over the messages, so not an IconButton: the one round, raised button in the app.
              <Hint
                label="Jump to the latest"
                render={
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="Jump to the latest"
                    onClick={() => toEnd(true)}
                    className="absolute bottom-4 left-1/2 z-10 size-9 -translate-x-1/2 rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_16px_rgb(0_0_0/0.35)] ring-1 ring-foreground/15 hover:bg-accent hover:text-accent-foreground"
                  />
                }
              >
                <ArrowDownIcon />
              </Hint>
            ) : null}
          </div>
          <QueuedMessages
            queued={live.queued}
            onWithdraw={(id) => report(conversation.withdraw(id))}
          />
          {draft === undefined && conversation.conversationId !== undefined ? (
            <WorkerTray
              conversationId={conversation.conversationId}
              workspace={conversation.workspace}
              sent={sent}
              {...(onOpen === undefined ? {} : { onOpen })}
            />
          ) : null}
          {draft?.context === undefined ? null : (
            <div className="mx-auto w-full max-w-3xl px-5">{draft.context}</div>
          )}
          {draft === undefined && live.busy ? (
            <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5 px-5 pb-1.5 text-xs">
              <span className="flex items-center gap-1.5 rounded-md bg-info/12 px-2 py-0.5 text-info">
                <StatusIcon status="working" dot />
                Running
              </span>
              {activeAgent === undefined ? null : (
                <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                  {activeAgent.name}
                </span>
              )}
            </div>
          ) : null}
          <Composer
            focusKey={conversation.conversationId}
            busy={live.busy}
            {...(live.failure !== undefined &&
            !live.busy &&
            live.failure.reason !== "reset"
              ? { onContinue: () => report(conversation.continueAnswer()) }
              : {})}
            images
            skills={skills}
            agents={agents}
            activeAgent={agentName}
            placeholder={
              live.busy && draft === undefined
                ? (live.asks?.length ?? 0) > 0
                  ? "Or reply here instead of answering…"
                  : "Steer it while it works…"
                : coordinatorProfile !== undefined
                  ? `Ask ${coordinatorProfile.name} anything about your work…`
                  : place.conversation?.coordinatorOf !== undefined
                    ? "Tell the coordinator what you need; it decides who does it…"
                    : place.project === undefined && draft === undefined
                      ? "Ask anything; nothing here touches a project…"
                      : `Message ${activeAgent?.name ?? "the agent"}…`
            }
            {...(draft === undefined ? { onAgent: switchAgent } : {})}
            pathScope={pathScope}
            onSend={(message, mode, images) => {
              pinned.current = true;
              setProblem(undefined);
              if (draft === undefined) {
                setSent((count) => count + 1);
                return send(message, mode, images);
              }
              setStarting(message);
              setProblem(undefined);
              void draft.start(message, images).then((failed) => {
                setStarting(undefined);
                setProblem(failed);
              });
            }}
            onStop={stop}
            controls={composerControls}
            {...(placeholder === undefined ? {} : { placeholder })}
          />
        </div>
      </SkillNamesProvider>
    </FilesContext.Provider>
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
    <div className="flex flex-col items-center gap-3 py-[18vh] text-center">
      <Logo size={40} className="text-muted-foreground" />
      <h2 className="text-2xl font-medium">What shall we work on?</h2>
    </div>
  );
}

function ItemView({
  item,
  conversationId,
  loadFull,
  onBranch,
  task,
}: {
  item: Item;
  /** The first message of a worker: the task, collapsed, as Markdown. */
  task?: boolean;
  /** For the images a message carries. */
  conversationId?: number | undefined;
  loadFull: (id: number) => Promise<void>;
  /** Fork at this item; with text, edit this user message in a fork. Absent while the agent works. */
  onBranch?: (at: number, edited?: string) => void;
}) {
  switch (item.kind) {
    case "user":
      if (task === true) return <TaskCard text={item.text.text} />;
      if (item.images !== undefined && conversationId !== undefined)
        return (
          <div className="flex flex-col items-end gap-1">
            <MessageFrom from={item.from} />
            <MessageImages
              urls={Array.from(
                { length: item.images },
                (_, n) =>
                  `/api/conversations/${conversationId}/messages/${item.id}/images/${n}`,
              )}
            />
            {item.text.text === "" ? null : (
              <UserMessage text={item.text.text} />
            )}
          </div>
        );
      // Only the owner's own messages can be edited; another sender's stay as they came.
      return onBranch === undefined ||
        item.text.truncated ||
        (item.from !== undefined && item.from.trust !== "owner") ? (
        <UserMessage text={item.text.text} from={item.from} />
      ) : (
        <EditableUserMessage
          text={item.text.text}
          onEdit={(edited) => onBranch(item.id, edited)}
        />
      );
    case "assistant":
    case "toolResult":
      return (
        <AgentTurn
          items={[item]}
          loadFull={loadFull}
          {...(onBranch === undefined ? {} : { onBranch })}
        />
      );
    case "note":
      return item.detail === undefined ? (
        <p className="text-center text-xs text-muted-foreground">{item.text}</p>
      ) : (
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine className="justify-center text-xs">
                <TraceIcon>
                  <ScrollTextIcon className="size-3.5" />
                </TraceIcon>
                <TraceTitle className="font-normal text-muted-foreground">
                  {item.text}
                </TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent
              className={`${TRACE_BODY} text-sm whitespace-pre-wrap`}
            >
              {item.detail.text}
              <More text={item.detail} onMore={() => loadFull(item.id)} />
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      );
  }
}

function AgentMessage({ children }: { children: ReactNode }) {
  return (
    <Message>
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {children}
      </MessageContent>
    </Message>
  );
}

type Turn = { kind: "agent"; items: Item[] } | { kind: "item"; item: Item };

/** The transcript in turns: everything the agent did between two of your messages is one turn. */
function turns(items: readonly Item[]): Turn[] {
  const out: Turn[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind === "assistant" || item.kind === "toolResult") {
      if (last?.kind === "agent") last.items.push(item);
      else out.push({ kind: "agent", items: [item] });
    } else out.push({ kind: "item", item });
  }
  return out;
}

/**
 * One turn of the agent's: its words and thoughts in order, each run of tool calls (paired with their results) folded
 * into one line, and under it the turn's actions.
 */
function AgentTurn({
  items,
  liveTools = [],
  loadFull,
  onBranch,
  onRetry,
}: {
  items: Item[];
  /** Tries the last answer again; given to the newest turn when the conversation is idle and failed. */
  onRetry?: () => void;
  /** Calls under way now: a call already in the transcript shows its progress from here. */
  liveTools?: Live["tools"];
  loadFull: (id: number) => Promise<void>;
  onBranch?: (at: number, edited?: string) => void;
}) {
  const results = new Map<string, Extract<Item, { kind: "toolResult" }>>();
  for (const item of items)
    if (item.kind === "toolResult") results.set(item.callId, item);
  const called = new Set<string>();
  const parts: Part[] = [];
  let steps: ToolStep[] = [];
  // Runs of the same error become one row, put in place when something else comes after them.
  let failures: ErrorEntry[] = [];
  const history = items.flatMap((item) =>
    item.kind === "assistant"
      ? [
          {
            id: item.id,
            error: item.error,
            hasText: item.blocks.some(
              (block) => block.type === "text" && block.text.text.trim() !== "",
            ),
          },
        ]
      : [],
  );
  const flushErrors = () => {
    const groups = groupErrors(failures);
    groups.forEach((group, index) => {
      const quiet = answeredAfter(group, history);
      const newest = index === groups.length - 1 && failures.length > 0;
      parts.push({
        key: group.key,
        render: () => (
          <ErrorGroupRow
            group={group}
            quiet={quiet}
            onRetry={
              group.retryable && newest && !quiet && onRetry !== undefined
                ? onRetry
                : undefined
            }
          />
        ),
      });
    });
    failures = [];
  };
  const flush = () => {
    if (steps.length > 0) {
      const run = steps;
      parts.push({
        key: `steps-${run[0]?.callId}`,
        // A task handed to another agent stays in view as its own card; the rest is work to fold away.
        ...(run.some((step) => isCardStep(step)) ? {} : { work: run }),
        render: (flat) => <ToolSteps steps={run} flat={flat} />,
      });
      steps = [];
    }
    flushErrors();
  };
  const stepOf = (
    callId: string,
    name: string,
    args: Text | undefined,
  ): ToolStep => {
    const result = results.get(callId);
    const underway =
      result === undefined
        ? liveTools.find((tool) => tool.callId === callId)
        : undefined;
    return {
      callId,
      name,
      ...(underway === undefined
        ? {}
        : {
            running: underway.status === "running",
            ...(underway.output === undefined
              ? {}
              : {
                  result: {
                    isError: false,
                    output: {
                      ...underway.output,
                      text: `${underway.output.truncated ? "…" : ""}${underway.output.text}`,
                    },
                  },
                }),
          }),
      ...(args === undefined ? {} : { arguments: args }),
      ...(result === undefined
        ? {}
        : {
            result,
            more: (
              <More text={result.output} onMore={() => loadFull(result.id)} />
            ),
          }),
    };
  };
  for (const item of items) {
    if (item.kind === "toolResult") {
      // A result whose call is on an older page.
      if (!called.has(item.callId))
        steps.push(stepOf(item.callId, item.name, undefined));
      continue;
    }
    if (item.kind !== "assistant") continue;
    item.blocks.forEach((block, index) => {
      const key = `${item.id}-${index}`;
      if (block.type === "toolCall") {
        flushErrors();
        called.add(block.callId);
        steps.push(stepOf(block.callId, block.name, block.arguments));
        return;
      }
      if (block.type === "text") {
        if (block.text.text.trim() === "") return;
        flush();
        parts.push({
          key,
          render: () => (
            <div>
              <Markdown text={block.text.text} />
              <More text={block.text} onMore={() => loadFull(item.id)} />
            </div>
          ),
        });
        return;
      }
      // Some models send an empty thinking block even when they did not reason: show nothing for it.
      if (block.text.text.trim() === "") return;
      flush();
      parts.push({
        key,
        work: [],
        render: () => <Thinking text={block.text.text} />,
      });
    });
    if (item.stopReason === "aborted") {
      flush();
      parts.push({
        key: `${item.id}-stopped`,
        render: () => <Notice tone="warning">This answer was stopped.</Notice>,
      });
    }
    if (item.error !== undefined) {
      if (steps.length > 0) flush();
      failures.push({ id: item.id, error: item.error });
    }
  }
  flush();
  // Actions go under a turn that ended in an answer, not under one still calling tools.
  const answer = items.findLast(
    (item) => item.kind === "assistant" && item.stopReason !== "toolUse",
  );
  const words = items
    .flatMap((item) =>
      item.kind === "assistant"
        ? item.blocks.flatMap((block) =>
            block.type === "text" ? [block.text.text] : [],
          )
        : [],
    )
    .join("\n\n")
    .trim();
  return (
    <Message className="group/turn flex-col">
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {folded(parts)}
      </MessageContent>
      {answer === undefined ? null : (
        <MessageFooter className="-mt-1 -ml-1.5 gap-0.5 px-0">
          {words === "" ? null : <CopyAction text={words} />}
          {onBranch === undefined ? null : (
            <IconButton
              className="text-muted-foreground"
              label="Branch in a new conversation"
              onClick={() => onBranch(answer.id)}
            >
              <GitBranchIcon />
            </IconButton>
          )}
        </MessageFooter>
      )}
    </Message>
  );
}

/** One piece of a turn: what it draws, and, when it is work (a thought or tool calls) rather than words, its steps. */
type Part = {
  key: string;
  work?: ToolStep[];
  render: (flat: boolean) => ReactNode;
};

/** The turn's parts, with each run of work between two pieces of words folded into one row. */
function folded(parts: readonly Part[]): ReactNode[] {
  return foldWork(parts).map((item) =>
    item.kind === "group" ? (
      <WorkGroup key={`work-${item.parts[0]?.key}`} parts={item.parts} />
    ) : (
      <div key={item.part.key}>{item.part.render(false)}</div>
    ),
  );
}

/**
 * Thoughts and tool calls between two pieces of words, as one row: what it took, opening to each step, which opens
 * to its own detail. It is open while a call runs.
 */
function WorkGroup({ parts }: { parts: readonly Part[] }) {
  const steps = parts.flatMap((part) => part.work ?? []);
  const running = steps.some((step) => step.running);
  const failed = steps.filter((step) => step.result?.isError).length;
  const took = steps.reduce(
    (total, step) => total + (step.result?.durationMs ?? 0),
    0,
  );
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? "running" : undefined}>
            <TraceIcon>
              {running ? (
                <Spinner className="size-3.5" />
              ) : (
                <ListTreeIcon className="size-3.5" />
              )}
            </TraceIcon>
            <TraceTitle>
              {running ? "Working" : took < 1000 ? "Worked" : "Worked for"}
            </TraceTitle>
            {took < 1000 || running ? null : (
              <span className="text-muted-foreground tabular-nums">
                {took < 60_000
                  ? `${Math.round(took / 1000)} s`
                  : `${Math.floor(took / 60_000)} min ${Math.round((took % 60_000) / 1000)} s`}
              </span>
            )}
            {steps.length === 0 ? null : (
              <span className="text-muted-foreground tabular-nums">
                · {steps.length} step{steps.length === 1 ? "" : "s"}
              </span>
            )}
            {failed > 0 ? (
              <span className="text-destructive">{failed} failed</span>
            ) : null}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={`${TRACE_BODY} gap-1.5`}>
          {parts.map((part) => (
            <div key={part.key}>{part.render(true)}</div>
          ))}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      className="text-muted-foreground"
      label={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard
          .writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined)
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </IconButton>
  );
}

function EditableUserMessage({
  text,
  onEdit,
}: {
  text: string;
  onEdit: (text: string) => void;
}) {
  const [editing, setEditing] = useState<string>();
  if (editing === undefined)
    return (
      <UserMessage
        text={text}
        action={
          <IconButton
            className="text-muted-foreground"
            label="Edit (opens a new branch)"
            onClick={() => setEditing(text)}
          >
            <PencilIcon />
          </IconButton>
        }
      />
    );
  const save = () => {
    const edited = editing.trim();
    if (edited === "" || edited === text.trim()) return setEditing(undefined);
    setEditing(undefined);
    onEdit(edited);
  };
  return (
    <div className="ml-auto flex w-[85%] flex-col items-end gap-2">
      <Textarea
        value={editing}
        autoFocus
        aria-label="Edit message"
        onChange={(event) => setEditing(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setEditing(undefined);
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          }
        }}
        className="min-h-20 text-(length:--chat-text)"
      />
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setEditing(undefined)}>
          Cancel
        </Button>
        <Button size="sm" onClick={save}>
          Send edit
        </Button>
      </div>
    </div>
  );
}

/**
 * A small icon button on a message, muted until its message is hovered so a long transcript stays calm. Its tooltip
 * names it.
 */
function UserMessage({
  text,
  note,
  action,
  from,
}: {
  text: string;
  note?: string;
  /** An icon button just left of the bubble, such as Edit. */
  action?: ReactNode;
  /** Who sent it, when Core knows; a chip shows anyone but the owner. */
  from?: Provenance | undefined;
}) {
  const skillNames = useSkillNames();
  const agentNames = useAgentNames();
  const canCopy = text.trim() !== "";
  const bubble = (
    <Bubble
      variant="secondary"
      align="end"
      // A soft tint of the accent, mixed into the background, as your own messages' colour.
      className="min-w-0 *:data-[slot=bubble-content]:bg-[color-mix(in_oklab,var(--primary)_18%,var(--background))] *:data-[slot=bubble-content]:text-foreground"
    >
      <BubbleContent className="rounded-2xl px-4 py-2.5 text-(length:--chat-text) whitespace-pre-wrap">
        <MarkedText text={text} skills={skillNames} agents={agentNames} />
      </BubbleContent>
    </Bubble>
  );
  const actions =
    !canCopy && action === undefined ? null : (
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {canCopy ? <CopyAction text={text} /> : null}
        {action}
      </div>
    );
  const row =
    actions === null ? (
      <div className="max-w-[85%]">{bubble}</div>
    ) : (
      <div className="flex max-w-[85%] items-center justify-end gap-1">
        {actions}
        {bubble}
      </div>
    );
  return (
    <Message align="end" className="group flex-col items-end gap-1">
      {from !== undefined && from.trust !== "owner" ? (
        // The sender's chip sits just above the bubble; Message lays its children out in a row.
        <div className="flex w-full flex-col items-end gap-1">
          <MessageFrom from={from} />
          {row}
        </div>
      ) : (
        row
      )}
      {note !== undefined ? <MessageFooter>{note}</MessageFooter> : null}
    </Message>
  );
}

function Pending({ message }: { message: Outgoing }) {
  const note = message.state === "sending" ? "Sending…" : "Sent";
  if (message.images === undefined)
    return <UserMessage text={message.text} note={note} />;
  return (
    <div className="flex flex-col items-end gap-1">
      <MessageImages
        urls={message.images.map(
          (image) => `data:${image.mimeType};base64,${image.data}`,
        )}
      />
      <UserMessage text={message.text || " "} note={note} />
    </div>
  );
}

/** Images sent with a message, beside each other at the right; each opens whole in a new tab. */
function MessageImages({ urls }: { urls: readonly string[] }) {
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
      {urls.map((url, n) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="overflow-hidden rounded-xl"
        >
          <img
            src={url}
            alt={`Attachment ${n + 1}`}
            loading="lazy"
            className="max-h-48 max-w-64 object-cover"
          />
        </a>
      ))}
    </div>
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

/**
 * An error, such as a provider's: often one long line of JSON, so it wraps inside its own box and scrolls there when
 * tall, and never widens the conversation.
 */
function ErrorBlock({ text }: { text: string }) {
  return (
    <CodeBlock size="sm" variant="destructive" role="alert">
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent wrap className="max-h-40 pr-9 text-xs">
        <span className="flex items-start gap-1.5">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0">{text}</span>
        </span>
      </CodeBlockContent>
    </CodeBlock>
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
      <span className="min-w-0 break-words">{children}</span>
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

/** Messages waiting to go in, just above the box: steering ones join the work, queued ones wait for the answer. */
function QueuedMessages({
  queued,
  onWithdraw,
}: {
  queued: Live["queued"];
  onWithdraw: (submissionId: number) => void;
}) {
  if (queued.length === 0) return null;
  return (
    <ul
      aria-label="Waiting to be sent"
      className="mx-auto mb-1.5 flex w-full max-w-3xl flex-col gap-1 px-4"
    >
      {queued.map((item) => (
        <li
          key={item.submissionId}
          className="flex h-9 items-center gap-2.5 rounded-xl bg-muted/60 pr-1 pl-3 text-sm"
        >
          <Hint
            label={
              item.mode === "steer"
                ? "Steering: joins after the current step"
                : "Queued: sent after the answer"
            }
            render={
              <span
                role="img"
                aria-label={
                  item.mode === "steer"
                    ? "Steering: joins after the current step"
                    : "Queued: sent after the answer"
                }
                className="flex shrink-0 text-foreground/70 [&_svg]:size-4"
              />
            }
          >
            {item.mode === "steer" ? <CornerDownRightIcon /> : <ListPlusIcon />}
          </Hint>
          <span className="min-w-0 flex-1 truncate">{item.text}</span>
          <IconButton
            label="Withdraw"
            onClick={() => onWithdraw(item.submissionId)}
          >
            <XIcon />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

/** The tool calls the transcript shows already. */
function shownCalls(items: readonly Item[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items)
    if (item.kind === "assistant")
      for (const block of item.blocks)
        if (block.type === "toolCall") ids.add(block.callId);
  return ids;
}

function LiveView({
  shown,
  errorShown,
  live,
  text,
  onAnswer,
  parked = false,
  onPark,
}: {
  shown: ReadonlySet<string>;
  /** The transcript's last answer already shows its error as a row. */
  errorShown: boolean;
  live: Live;
  text: { generation: string; text: string } | undefined;
  onAnswer: (callId: string, answer: AskAnswer) => Promise<string | undefined>;
  /** The questions were set aside for later. */
  parked?: boolean;
  onPark?: (parked: boolean) => void;
}) {
  const asked = new Set((live.asks ?? []).map((ask) => ask.callId));
  const tools = live.tools.filter(
    (tool) => !asked.has(tool.callId) && !shown.has(tool.callId),
  );
  const [now, setNow] = useState(Date.now());
  const retryAt = live.generation?.retryAt;
  useEffect(() => {
    if (retryAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [retryAt]);

  return (
    <>
      {(live.asks ?? []).map((ask) => (
        <AskCard
          key={ask.callId}
          question={ask.question}
          onAnswer={(answer) => onAnswer(ask.callId, answer)}
          parked={parked}
          {...(onPark === undefined ? {} : { onPark })}
        />
      ))}
      {tools.length > 0 ? (
        <AgentMessage>
          <ToolSteps
            steps={tools.map((tool) => ({
              callId: tool.callId,
              name: tool.name,
              running: tool.status === "running",
              ...(tool.output === undefined
                ? {}
                : {
                    result: {
                      isError: false,
                      output: {
                        ...tool.output,
                        text: `${tool.output.truncated ? "…" : ""}${tool.output.text}`,
                      },
                    },
                  }),
            }))}
          />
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
      {(live.compactions ?? []).map((compaction) => (
        <p
          key={`${compaction.trigger}-${compaction.attempt}`}
          role="status"
          className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"
        >
          <Spinner className="size-3.5" />
          {compaction.trigger === "manual"
            ? "Summarizing older messages"
            : "The context is filling up: summarizing older messages"}
          {compaction.blocking ? " before the next answer" : ""}
          {compaction.retryError === undefined
            ? "…"
            : ` (retrying after: ${compaction.retryError})`}
        </p>
      ))}
      {live.compactionFailure === undefined ? null : (
        <Notice tone="warning">
          Summarizing older messages failed: {live.compactionFailure.error}
        </Notice>
      )}
      {/* A stopped answer already says so under it; Continue is the message box's main button. */}
      {live.failure !== undefined &&
      !live.busy &&
      live.failure.reason !== "aborted" &&
      !(errorShown && live.failure.reason === "model_error") ? (
        <ErrorBlock
          text={`The last answer failed (${failureText(live.failure.reason)}${live.failure.detail !== undefined ? `: ${live.failure.detail}` : ""}).`}
        />
      ) : null}
    </>
  );
}

/** Durable's reasons a run ended without an answer, in words. */
function failureText(reason: string): string {
  switch (reason) {
    case "model_error":
      return "the model returned an error";
    case "no_model":
      return "no model is set";
    case "interrupted":
      return "Core stopped while the model answered";
    case "restart_limit":
      return "it kept crashing";
    case "turn_limit":
      return "it reached its tool step limit";
    case "nothing_to_answer":
      return "there was nothing to answer";
    default:
      return reason;
  }
}

/** Under a turn that changed files: how many, and the way to look at them. */
function ChangeCard({
  files,
  onReview,
}: {
  files: Output[];
  onReview: () => void;
}) {
  const changed = files.filter((file) => !file.failed);
  if (changed.length === 0) return null;
  return (
    <div className="flex items-center gap-3 rounded-xl bg-card px-3.5 py-2.5 text-sm">
      <FileDiffIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">
          {changed.length} file{changed.length === 1 ? "" : "s"} changed
        </span>
        <span className="text-muted-foreground">
          {" "}
          ·{" "}
          {changed
            .slice(0, 3)
            .map((file) => file.path.split("/").at(-1))
            .join(", ")}
          {changed.length > 3 ? "…" : ""}
        </span>
      </span>
      <Button size="sm" variant="secondary" onClick={onReview}>
        Review
      </Button>
    </div>
  );
}
