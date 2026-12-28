// The part of a studio's pill over its message box: one line on how the agent stands, which unfolds to the whole answer,
// or to the question the agent waits on, so that both are read and answered with the studio still in sight.
import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import {
  cn,
  IconButton,
  type Status,
  StatusIcon,
  STATUS as WORK,
} from "@workstation/ui";
import { ChevronDownIcon, ChevronUpIcon, PanelLeftIcon } from "lucide-react";
import { useState } from "react";
import { CardsContext } from "@/features/conversation/cards/card.ts";
import type { useBoxOffers } from "@/features/conversation/chat/composer/use-box-offers.ts";
import { SkillNamesProvider } from "@/features/conversation/chat/mentions/mentions.tsx";
import { AskCard } from "@/features/conversation/chat/questions/AskCard.tsx";
import { turns } from "@/features/conversation/chat/steps/work-groups.ts";
import { AgentTurn } from "@/features/conversation/chat/transcript/AgentTurn.tsx";
import { DrawnPictures } from "@/features/conversation/chat/transcript/transcript-parts.tsx";
import { useCards } from "@/features/conversation/chat/use-cards.ts";
import { FilesContext } from "@/state/window/talk-context.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import type { Conversation } from "./talk.ts";

export type PillAsk = {
  callId: string;
  question: AskQuestion;
  saved: boolean;
  answer: (answer: AskAnswer) => Promise<string | undefined>;
};

/**
 * The questions the agent waits on, those set aside for later last: its own, and those a coordinator asked for its
 * workers without waiting itself, which only the workspace carries.
 */
export function pillAsks({
  workspace,
  conversationId,
  live,
  answer,
}: Pick<
  Conversation,
  "workspace" | "conversationId" | "live" | "answer"
>): PillAsk[] {
  const here = (workspace?.questions ?? []).filter(
    (item) => item.conversationId === conversationId,
  );
  const own = (live.asks ?? []).map(({ callId, question }) => ({
    callId,
    question,
    saved: here.some(
      (item) => item.callId === callId && item.state === "saved",
    ),
    answer: (reply: AskAnswer) => answer(callId, reply),
  }));
  const forWorkers = here
    .filter(
      (item) =>
        item.detached === true &&
        item.state !== "resolved" &&
        !own.some((ask) => ask.callId === item.callId),
    )
    .map(({ conversationId: at, callId, question, state }) => ({
      callId,
      question,
      saved: state === "saved",
      answer: (reply: AskAnswer) =>
        workspaceApi.answerQuestion(at, callId, reply),
    }));
  return [...own, ...forWorkers].sort(
    (a, b) => Number(a.saved) - Number(b.saved),
  );
}

export function PillTalk({
  conversation,
  state,
  ask,
  offers,
  reading,
  onReading,
  onOpenChat,
  onOpenSteps,
}: {
  conversation: Conversation;
  state: { status: Status; text: string };
  /** The question to answer first. */
  ask: PillAsk | undefined;
  offers: Pick<ReturnType<typeof useBoxOffers>, "skills" | "agents">;
  /** Answers show unfolded: one was unfolded before, and not folded since. */
  reading: boolean;
  onReading: (reading: boolean) => void;
  onOpenChat: () => void;
  /** Opens the chat at the steps of its newest answer. */
  onOpenSteps: () => void;
}) {
  /** A question comes unfolded: the agent waits for it. This one was folded away. */
  const [folded, setFolded] = useState<string>();
  const cards = useCards(conversation);
  const { conversationId, items } = conversation;
  const answer =
    state.status === "done"
      ? turns(items).findLast((turn) => turn.kind === "agent")
      : undefined;
  const asked =
    state.status === "waiting" || state.status === "parked" ? ask : undefined;
  const folds = asked !== undefined || answer !== undefined;
  const open = asked !== undefined ? folded !== asked.callId : folds && reading;
  const toggle = () =>
    asked !== undefined
      ? setFolded(open ? asked.callId : undefined)
      : onReading(!open);
  const { text: tone } = WORK[state.status];
  if (!open)
    return (
      <button
        type="button"
        onClick={folds ? toggle : onOpenChat}
        {...(folds ? { "aria-expanded": false } : {})}
        className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 py-1 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <StatusIcon status={state.status} dot />
        <span
          aria-live="polite"
          className={cn("min-w-0 flex-1 truncate", tone)}
        >
          {state.text}
        </span>
        {folds ? (
          <ChevronUpIcon className="size-3.5 shrink-0 text-muted-foreground" />
        ) : null}
      </button>
    );
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 pl-2.5 text-xs">
        <StatusIcon status={state.status} dot />
        <span className={cn("flex-1", tone)}>{WORK[state.status].label}</span>
        <span className="flex">
          <IconButton label="Open the whole chat" onClick={onOpenChat}>
            <PanelLeftIcon />
          </IconButton>
          <IconButton
            label={
              asked === undefined ? "Fold the answer" : "Fold the question"
            }
            aria-expanded
            onClick={toggle}
          >
            <ChevronDownIcon />
          </IconButton>
        </span>
      </div>
      <div
        // Another answer or question starts at its top.
        key={asked?.callId ?? items.at(-1)?.id}
        style={{ ["--chat-text" as string]: "0.875rem" }}
        className={cn(
          "min-h-0 overflow-x-hidden overflow-y-auto border-b px-2.5 pt-1 pb-3",
          // A question has its buttons in sight where there is room.
          asked === undefined ? "max-h-80" : "max-h-[30rem]",
        )}
      >
        {asked !== undefined ? (
          <AskCard
            plain
            callId={asked.callId}
            question={asked.question}
            onAnswer={asked.answer}
            saved={asked.saved}
            {...(conversationId === undefined
              ? {}
              : {
                  onSave: (saved: boolean) =>
                    void workspaceApi.saveQuestion(
                      conversationId,
                      asked.callId,
                      saved,
                    ),
                })}
          />
        ) : answer?.kind === "agent" ? (
          <FilesContext.Provider value={conversationId}>
            <CardsContext.Provider value={cards}>
              <SkillNamesProvider skills={offers.skills} agents={offers.agents}>
                <AgentTurn
                  conversationId={conversationId}
                  items={answer.items}
                  loadFull={conversation.loadFull}
                  onSteps={onOpenSteps}
                />
                <DrawnPictures
                  items={answer.items}
                  conversationId={conversationId}
                />
              </SkillNamesProvider>
            </CardsContext.Provider>
          </FilesContext.Provider>
        ) : null}
      </div>
    </>
  );
}
