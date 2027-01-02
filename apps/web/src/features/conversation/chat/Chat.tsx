// The conversation: a title row, the transcript with lazy older pages, the answer being written, and the message
// box. The view stays at the newest message while you are there, and offers a jump back when you scroll away.
// Durable's controls sit where they apply: Edit on your messages, Copy and Branch under the agent's answers, messages
// not read yet at the end with Take back, Stop, Send now and Continue as the box's main button, /compact, /reset and
// /continue in the box, and a card for each question the agent waits on.

import type { Attachments } from "@workstation/protocol";
import { Button, ErrorLine, Hint, Spinner } from "@workstation/ui";
import { AlertTriangleIcon, ArrowDownIcon } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { SpendingWait } from "@/components/SpendingWait.tsx";
import { STATUS } from "@/components/status.ts";
import { loadedSkills } from "@/features/agent/agents/loaded-skills.ts";
import { useShownArtifacts } from "@/features/apps/artifacts/use-shown-artifacts.ts";
import { CardsContext } from "@/features/conversation/cards/card.ts";
import { TurnChangeCard } from "@/features/conversation/chat/changes/TurnChangeCard.tsx";
import { Composer } from "@/features/conversation/chat/composer/Composer.tsx";
import { useBoxOffers } from "@/features/conversation/chat/composer/use-box-offers.ts";
import { SkillNamesProvider } from "@/features/conversation/chat/mentions/mentions.tsx";
import {
  AthenaQuestions,
  WorkerQuestions,
} from "@/features/conversation/chat/questions/SharedQuestions.tsx";
import {
  isOwners,
  joined,
  turns,
} from "@/features/conversation/chat/steps/work-groups.ts";
import { AgentTurn } from "@/features/conversation/chat/transcript/AgentTurn.tsx";
import {
  LiveView,
  QueuedMessages,
} from "@/features/conversation/chat/transcript/LiveView.tsx";
import {
  useModelLines,
  useWriters,
} from "@/features/conversation/chat/transcript/ModelLine.tsx";
import { ProjectReports } from "@/features/conversation/chat/transcript/ProjectReports.tsx";
import {
  EmptyConversation,
  ItemView,
  LoadingTranscript,
} from "@/features/conversation/chat/transcript/Transcript.tsx";
import { DrawnPictures } from "@/features/conversation/chat/transcript/transcript-parts.tsx";
import {
  editKey,
  Pending,
} from "@/features/conversation/chat/transcript/UserMessage.tsx";
import { useJump } from "@/features/conversation/chat/transcript/use-jump.ts";
import { useTranscriptScroll } from "@/features/conversation/chat/transcript/use-transcript-scroll.ts";
import { WorkerTray } from "@/features/conversation/chat/workers/WorkerTray.tsx";
import { useChangedFiles } from "@/state/conversations/changes.ts";
import { putDraft } from "@/state/drafts/drafts.ts";
import {
  conversationPlace,
  giveBackMessage,
  NEW_CONVERSATION,
} from "@/state/drafts/message-drafts.ts";
import { FilesContext } from "@/state/window/talk-context.ts";
import { placeOf, workspaceApi } from "@/state/workspace/workspace.ts";
import { ChatHeader, coordinatorProfile, DraftHeader } from "./ChatHeader.tsx";
import { useCards } from "./use-cards.ts";
import type { useConversation } from "./use-conversation.ts";
import { useConversationCommands } from "./use-conversation-commands.ts";

type Conversation = ReturnType<typeof useConversation>;

const NONE: never[] = [];

export function Chat({
  conversation,
  composerStart,
  composerControls,
  header = true,
  draft,
  empty: emptyView,
  placeholder,
  onOpen,
  controls,
  beside = false,
  commands = onOpen !== undefined,
}: {
  conversation: Conversation;
  /** The model, thinking level and so on, shown under the message box. */
  composerControls?: ReactNode;
  /** At the left under the message box, such as how full the context is. */
  composerStart?: ReactNode;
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
  /** Opens another conversation, such as a fork or an edit made here. */
  onOpen?: (id: number) => void;
  /** At the right end of the title row: what can be done with the place it stands in. */
  controls?: ReactNode;
  /** It stands beside its project's Lead, so its title says nothing of the project. */
  beside?: boolean;
  /** It owns the /compact, /reset and /continue commands: only one of two side by side does. */
  commands?: boolean;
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
  /** Messages sent here since it opened: each clears the finished workers. */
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
      if ("id" in result) return onOpen(result.id);
      setProblem(result.error);
      if (edited !== undefined)
        putDraft(editKey(conversation.conversationId, at), edited);
    });
  };
  const cards = useCards(conversation);
  useShownArtifacts(conversation.conversationId);
  useConversationCommands(conversation, commands, setProblem);
  const {
    skills,
    agents,
    agentName,
    activeAgent,
    switchAgent,
    pathScope,
    blind,
  } = useBoxOffers(conversation, commands, draft);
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
    useTranscriptScroll({
      items,
      text,
      live,
      outbox,
      before,
      loadOlder,
      model:
        place.conversation &&
        `${place.conversation.model.provider}/${place.conversation.model.modelId}`,
    });
  useJump(conversation, scroller, unpin);
  const allTurns = useMemo(() => turns(items), [items]);
  const modelLine = useModelLines(
    allTurns,
    place.conversation?.model,
    conversation.providers,
  );
  const writerOf = useWriters(allTurns, conversation.providers);
  const changed = useChangedFiles(conversationId, live.busy);
  const lastTurn = allTurns.at(-1);
  const held =
    draft === undefined
      ? conversation.workspace?.spending?.find((wait) =>
          wait.conversations.includes(conversation.conversationId ?? 0),
        )
      : undefined;
  const activeTools = useMemo(
    () =>
      live.tools.filter(
        (tool) => !live.asks?.some((ask) => ask.callId === tool.callId),
      ),
    [live.tools, live.asks],
  );

  return (
    <FilesContext.Provider value={conversation.conversationId}>
      <CardsContext.Provider value={cards}>
        <SkillNamesProvider skills={skills} agents={agents}>
          <div className="flex h-full min-h-0 flex-col">
            {!header ? null : draft !== undefined ? (
              <DraftHeader title={draft.title} controls={controls} />
            ) : (
              <ChatHeader
                conversation={conversation}
                agent={activeAgent}
                skills={loaded}
                onDropAgent={() => report(switchAgent(null))}
                controls={controls}
                beside={beside}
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
                <div className="@container/chat mx-auto flex max-w-[760px] min-w-0 flex-col gap-6 px-5 pt-6 pb-10">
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
                  {allTurns.flatMap((turn, index) => [
                    modelLine(index),
                    turn.kind === "agent" ? (
                      <div
                        key={turn.items[0]?.id}
                        className="contents"
                        data-entry={turn.items.at(-1)?.id}
                      >
                        <AgentTurn
                          conversationId={conversationId}
                          items={turn.items}
                          model={writerOf(index)}
                          liveTools={turn === lastTurn ? activeTools : NONE}
                          newest={turn === lastTurn}
                          steered={isOwners(allTurns[index + 1])}
                          writing={turn === lastTurn ? text?.text : undefined}
                          working={turn === lastTurn && live.busy}
                          {...(turn === lastTurn
                            ? {
                                busySince: place.conversation?.busySince,
                                earlier: items,
                              }
                            : {})}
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
                    ) : turn.kind === "reports" ? (
                      <div
                        key={turn.reports[0]?.id}
                        className="contents"
                        data-entry={turn.reports.at(-1)?.id}
                      >
                        <ProjectReports
                          reports={turn.reports}
                          {...(onOpen === undefined ? {} : { onOpen })}
                        />
                      </div>
                    ) : (
                      <div
                        key={turn.item.id}
                        className="contents"
                        data-entry={turn.item.id}
                      >
                        <ItemView
                          item={turn.item}
                          justRead={live.busy && joined(allTurns, index)}
                          conversationId={conversation.conversationId}
                          loadFull={loadFull}
                          {...(onOpen === undefined ? {} : { onOpen })}
                          {...(!canBranch || live.busy
                            ? {}
                            : { onBranch: branch })}
                        />
                      </div>
                    ),
                  ])}
                  {live.busy && lastTurn?.kind !== "agent" ? (
                    <AgentTurn
                      conversationId={conversationId}
                      newest
                      items={NONE}
                      writing={text?.text}
                      liveTools={activeTools}
                      working
                      busySince={place.conversation?.busySince}
                      earlier={items}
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
                  {modelLine(allTurns.length)}
                  <QueuedMessages
                    queued={live.queued}
                    onWithdraw={(id) => report(conversation.withdraw(id))}
                    onSendNow={(message) =>
                      report(
                        conversation
                          .withdraw(message.submissionId)
                          .then((failed) =>
                            // Read meanwhile, or gone: it is not to be sent twice.
                            failed === undefined
                              ? send(message.text, "steer")
                              : failed,
                          ),
                      )
                    }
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
            {draft === undefined &&
            conversation.conversationId !== undefined ? (
              <WorkerTray
                conversationId={conversation.conversationId}
                workspace={conversation.workspace}
                providers={conversation.providers}
                sent={sent}
                {...(onOpen === undefined ? {} : { onOpen })}
              />
            ) : null}
            {held === undefined ? null : (
              <div className="mx-auto w-full max-w-[760px] px-5 pb-2">
                <div className="rounded-xl bg-warning/12 px-4 py-3">
                  <SpendingWait wait={held} />
                </div>
              </div>
            )}
            {draft?.context === undefined ? null : (
              <div className="mx-auto w-full max-w-[760px] px-5">
                {draft.context}
              </div>
            )}
            <Composer
              place={
                draft !== undefined
                  ? NEW_CONVERSATION
                  : conversation.requested === undefined
                    ? undefined
                    : conversationPlace(conversation.requested)
              }
              // A message goes where the stream is, which comes a moment after it was chosen.
              wait={draft === undefined && conversationId === undefined}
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
                    : "Write to it while it works…"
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
                  if (failed !== undefined)
                    giveBackMessage(NEW_CONVERSATION, message, carried);
                });
              }}
              onStop={stop}
              start={composerStart}
              controls={composerControls}
              blind={blind}
              {...(placeholder === undefined ? {} : { placeholder })}
            />
          </div>
        </SkillNamesProvider>
      </CardsContext.Provider>
    </FilesContext.Provider>
  );
}
