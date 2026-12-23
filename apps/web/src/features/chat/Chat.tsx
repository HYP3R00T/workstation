// The conversation: a title row, the transcript with lazy older pages, the answer being written, and the message
// box. The view stays at the newest message while you are there, and offers a jump back when you scroll away.
// Durable's controls sit where they apply: Edit on your messages, Copy and Branch under the agent's answers, waiting
// messages with Withdraw just above the message box, Stop, Steer, Queue and Continue as the box's main button, /compact,
// /reset and /continue in the box, and a card for each question the agent waits on.

import type { Attachments } from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  Hint,
  Spinner,
  StatusIcon,
  STATUS as WORK,
} from "@workstation/ui";
import { AlertTriangleIcon, ArrowDownIcon } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { SpendingWait } from "@/components/SpendingWait.tsx";
import { STATUS } from "@/components/status.ts";
import { loadedSkills } from "@/features/agents/loaded-skills.ts";
import {
  type Cards,
  CardsContext,
  cardAnswers,
} from "@/features/cards/card.ts";
import { call } from "@/lib/api.ts";
import { useActiveAgent, useAgents } from "@/state/agents.ts";
import { useChangedFiles } from "@/state/changes.ts";
import { useSkills } from "@/state/skills.ts";
import { FilesContext } from "@/state/viewed-file.ts";
import { placeOf, workspaceApi } from "@/state/workspace.ts";
import { AgentTurn } from "./AgentTurn.tsx";
import { ChatHeader, coordinatorProfile, DraftHeader } from "./ChatHeader.tsx";
import { Composer } from "./Composer.tsx";
import { LiveView, QueuedMessages } from "./LiveView.tsx";
import { SkillNamesProvider } from "./mentions.tsx";
import { AthenaQuestions, WorkerQuestions } from "./SharedQuestions.tsx";
import {
  EmptyConversation,
  ItemView,
  LoadingTranscript,
} from "./Transcript.tsx";
import { TurnChangeCard } from "./TurnChangeCard.tsx";
import { DrawnPictures } from "./transcript-parts.tsx";
import { Pending } from "./UserMessage.tsx";
import type { useConversation } from "./use-conversation.ts";
import { useConversationCommands } from "./use-conversation-commands.ts";
import { useJump } from "./use-jump.ts";
import { useTranscriptScroll } from "./use-transcript-scroll.ts";
import { WorkerTray } from "./WorkerTray.tsx";
import { turns } from "./work-groups.ts";

type Conversation = ReturnType<typeof useConversation>;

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
      attachments?: Attachments,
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
  const branch = (at: number, edited?: string) => {
    if (onOpen === undefined || !canBranch) return;
    setProblem(undefined);
    void conversation.fork(at, edited).then((result) => {
      if ("error" in result) setProblem(result.error);
      else onOpen(result.id);
    });
  };
  const cards = useMemo<Cards>(
    () => ({
      conversationId: conversation.conversationId,
      answers: cardAnswers(items, outbox),
      answer: (card, labels) =>
        send(labels.join(", ") || "None", undefined, { card }),
    }),
    [conversation.conversationId, items, outbox, send],
  );
  useConversationCommands(conversation, onOpen !== undefined, setProblem);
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
  const place = placeOf(conversation.workspace, conversation.conversationId);
  const conversationId = conversation.conversationId;
  // Each question waiting here is saved or reopened on its own, and stays as the owner left it across visits.
  const saveQuestion = useCallback(
    (callId: string, saved: boolean) => {
      if (conversationId === undefined) return;
      void workspaceApi.saveQuestion(conversationId, callId, saved);
    },
    [conversationId],
  );
  const savedHere = new Set(
    (conversation.workspace?.questions ?? []).flatMap((item) =>
      item.conversationId === conversationId && item.state === "saved"
        ? [item.callId]
        : [],
    ),
  );
  const profile = coordinatorProfile(conversation);
  const [starting, setStarting] = useState<string>();
  const loading =
    draft === undefined && conversation.loading && items.length === 0;
  const empty =
    !loading &&
    items.length === 0 &&
    outbox.length === 0 &&
    !live.busy &&
    starting === undefined;

  const { scroller, top, awayFromEnd, onScroll, toEnd, pin, unpin } =
    useTranscriptScroll({ items, text, live, outbox, before, loadOlder });
  useJump(conversation, scroller, unpin);
  const allTurns = turns(items);
  const changed = useChangedFiles(conversationId, live.busy);
  const lastTurn = allTurns.at(-1);
  // The same state the lists and the status bar give it: a question of its own means it waits, not that it works.
  const held =
    draft === undefined
      ? conversation.workspace?.spending?.find((wait) =>
          wait.conversations.includes(conversation.conversationId ?? 0),
        )
      : undefined;
  const doing =
    (live.asks?.length ?? 0) === 0
      ? held === undefined
        ? "working"
        : "parked"
      : place.conversation?.parked === true
        ? "parked"
        : "waiting";
  const activeTools = live.tools.filter(
    (tool) => !live.asks?.some((ask) => ask.callId === tool.callId),
  );

  return (
    <FilesContext.Provider value={conversation.conversationId}>
      <CardsContext.Provider value={cards}>
        <SkillNamesProvider skills={skills} agents={agents}>
          <div className="flex h-full min-h-0 flex-col">
            {!header ? null : draft !== undefined ? (
              <DraftHeader title={draft.title} />
            ) : (
              <ChatHeader
                conversation={conversation}
                agent={activeAgent}
                skills={loaded}
                onDropAgent={() => report(switchAgent(null))}
                canOpen={onOpen !== undefined}
              />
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
                  {allTurns.map((turn, index) =>
                    turn.kind === "agent" ? (
                      <div
                        key={turn.items[0]?.id}
                        className="contents"
                        data-entry={turn.items.at(-1)?.id}
                      >
                        <AgentTurn
                          conversationId={conversationId}
                          items={turn.items}
                          liveTools={turn === lastTurn ? activeTools : []}
                          working={turn === lastTurn && live.busy}
                          startedAt={
                            turn === lastTurn
                              ? place.conversation?.busySince
                              : undefined
                          }
                          waiting={
                            turn === lastTurn && (live.asks?.length ?? 0) > 0
                          }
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
                        <DrawnPictures
                          items={turn.items}
                          conversationId={conversation.conversationId}
                        />
                        {turn === lastTurn && live.busy ? null : (
                          <TurnChangeCard
                            conversationId={conversationId}
                            items={turn.items}
                            next={allTurns
                              .slice(index + 1)
                              .find((later) => later.kind === "agent")}
                            calls={changed}
                          />
                        )}
                      </div>
                    ) : (
                      <div
                        key={turn.item.id}
                        className="contents"
                        data-entry={turn.item.id}
                      >
                        <ItemView
                          item={turn.item}
                          conversationId={conversation.conversationId}
                          loadFull={loadFull}
                          {...(onOpen === undefined ? {} : { onOpen })}
                          {...(!canBranch || live.busy
                            ? {}
                            : { onBranch: branch })}
                        />
                      </div>
                    ),
                  )}
                  {live.busy && lastTurn?.kind !== "agent" ? (
                    <AgentTurn
                      items={[]}
                      liveTools={activeTools}
                      working
                      startedAt={place.conversation?.busySince}
                      waiting={(live.asks?.length ?? 0) > 0}
                      loadFull={loadFull}
                    />
                  ) : null}
                  <LiveView
                    errorShown={
                      items.findLast((item) => item.kind === "assistant")
                        ?.error !== undefined
                    }
                    live={live}
                    text={text}
                    onRetry={() => report(conversation.continueAnswer())}
                    onAnswer={conversation.answer}
                    saved={savedHere}
                    {...(conversation.conversationId === undefined
                      ? {}
                      : { onSave: saveQuestion })}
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
                    <ErrorLine className="text-sm">{problem}</ErrorLine>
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
                      onClick={() => toEnd()}
                      className="absolute bottom-4 left-1/2 z-10 size-9 -translate-x-1/2 rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_16px_rgb(0_0_0/0.35)] ring-1 ring-foreground/15 hover:bg-accent hover:text-accent-foreground"
                    />
                  }
                >
                  <ArrowDownIcon />
                </Hint>
              ) : null}
            </div>
            {profile === undefined ? null : (
              <AthenaQuestions
                workspace={conversation.workspace}
                {...(onOpen === undefined ? {} : { onOpen })}
              />
            )}
            {draft === undefined &&
            conversation.conversationId !== undefined ? (
              <WorkerQuestions
                workspace={conversation.workspace}
                conversationId={conversation.conversationId}
                {...(onOpen === undefined ? {} : { onOpen })}
              />
            ) : null}
            <QueuedMessages
              queued={live.queued}
              onWithdraw={(id) => report(conversation.withdraw(id))}
            />
            {draft === undefined &&
            conversation.conversationId !== undefined ? (
              <WorkerTray
                conversationId={conversation.conversationId}
                workspace={conversation.workspace}
                sent={sent}
                {...(onOpen === undefined ? {} : { onOpen })}
              />
            ) : null}
            {held === undefined ? null : (
              <div className="mx-auto w-full max-w-3xl px-5 pb-2">
                <div className="rounded-xl bg-warning/12 px-4 py-3">
                  <SpendingWait wait={held} />
                </div>
              </div>
            )}
            {draft?.context === undefined ? null : (
              <div className="mx-auto w-full max-w-3xl px-5">
                {draft.context}
              </div>
            )}
            {draft === undefined && live.busy ? (
              <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5 px-5 pb-1.5 text-xs">
                <span
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2 py-0.5",
                    WORK[doing].tint,
                    WORK[doing].text,
                  )}
                >
                  <StatusIcon status={doing} dot />
                  {WORK[doing].label}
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
              attachments
              skills={skills}
              agents={agents}
              activeAgent={agentName}
              placeholder={
                live.busy && draft === undefined
                  ? (live.asks?.length ?? 0) > 0
                    ? // A project's question waits for its answer: a message here waits its turn and settles nothing.
                      place.conversation?.coordinatorOf !== undefined ||
                      place.conversation?.workerOf !== undefined
                      ? "Message it; the question keeps waiting for your answer…"
                      : "Or reply here instead of answering…"
                    : "Steer it while it works…"
                  : profile !== undefined
                    ? `Ask ${profile.name} anything about your work…`
                    : place.conversation?.coordinatorOf !== undefined
                      ? "Tell the Lead what you need; it decides who does it…"
                      : place.project === undefined && draft === undefined
                        ? "Ask anything; nothing here touches a project…"
                        : `Message ${activeAgent?.name ?? "the agent"}…`
              }
              {...(draft === undefined ? { onAgent: switchAgent } : {})}
              pathScope={pathScope}
              onSend={(message, mode, carried) => {
                pin();
                setProblem(undefined);
                if (draft === undefined) {
                  setSent((count) => count + 1);
                  void send(message, mode, carried).then(setProblem);
                  return;
                }
                setStarting(message);
                setProblem(undefined);
                void draft.start(message, carried).then((failed) => {
                  setStarting(undefined);
                  setProblem(failed);
                });
              }}
              onStop={stop}
              controls={composerControls}
              blind={
                (place.conversation ?? conversation.providers)?.controls
                  ?.images === false
              }
              {...(placeholder === undefined ? {} : { placeholder })}
            />
          </div>
        </SkillNamesProvider>
      </CardsContext.Provider>
    </FilesContext.Provider>
  );
}
