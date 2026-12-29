// The answer being written, and the messages waiting for it.

import {
  type AskAnswer,
  failureOf,
  failureWords,
  type Live,
} from "@workstation/protocol";
import { Button, Spinner } from "@workstation/ui";
import { useEffect, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { AskCard } from "@/features/conversation/chat/questions/AskCard.tsx";
import { LONG_TEXT } from "@/features/conversation/chat/steps/activity.ts";
import { failureText } from "@/state/conversations/run-state.ts";
import { unsent } from "@/state/drafts/prefill.ts";
import { AgentMessage } from "./AgentTurn.tsx";
import { ErrorGroupRow } from "./ErrorGroupRow.tsx";
import { Notice } from "./transcript-parts.tsx";
import { UserMessage } from "./UserMessage.tsx";

/** The owner's messages the agent has not read yet, in the place they will have. */
export function QueuedMessages({
  queued,
  onWithdraw,
  onSendNow,
}: {
  queued: Live["queued"];
  onWithdraw: (submissionId: number) => void;
  onSendNow: (message: Live["queued"][number]) => void;
}) {
  // In the order it reads them.
  const own = unsent(queued);
  const order = [
    ...own.filter(({ mode }) => mode === "steer"),
    ...own.filter(({ mode }) => mode !== "steer"),
  ];
  return order.map((item) => (
    <UserMessage
      key={item.submissionId}
      text={item.text || " "}
      note={
        <span className="flex items-center gap-1">
          {item.mode === "steer" ? "On its way" : "After this answer"}
          {/* Sent anew, it would lose what it carries. */}
          {item.mode === "steer" || item.carries === true ? null : (
            <Button variant="ghost" size="xs" onClick={() => onSendNow(item)}>
              Send now
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onWithdraw(item.submissionId)}
          >
            Take back
          </Button>
        </span>
      }
    />
  ));
}

export function LiveView({
  errorShown,
  live,
  text,
  onRetry,
  onAnswer,
  saved,
  onSave,
}: {
  /** The transcript's last answer already shows its error as a row. */
  errorShown: boolean;
  live: Live;
  text: { generation: string; text: string } | undefined;
  /** Answers again after a failure. */
  onRetry: () => void;
  onAnswer: (callId: string, answer: AskAnswer) => Promise<string | undefined>;
  /** The calls whose questions were set aside for later. */
  saved: ReadonlySet<string>;
  onSave?: (callId: string, saved: boolean) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const retryAt = live.generation?.retryAt;
  // Whether a short text is the answer shows only when the turn ends or a step follows. Until then it is in the line
  // over the answer and in the panel, so that nothing shows here and goes again.
  const long = (text?.text.length ?? 0) > LONG_TEXT;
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
          callId={ask.callId}
          question={ask.question}
          onAnswer={(answer) => onAnswer(ask.callId, answer)}
          saved={saved.has(ask.callId)}
          {...(onSave === undefined
            ? {}
            : { onSave: (next: boolean) => onSave(ask.callId, next) })}
        />
      ))}
      {live.generation !== undefined && (long || retryAt !== undefined) ? (
        <AgentMessage>
          {text === undefined || !long ? null : (
            <div className="streaming">
              <Markdown text={text.text} />
            </div>
          )}
          {retryAt !== undefined ? (
            <Notice tone="warning">
              {live.generation.retryError === undefined
                ? ""
                : `${failureOf(live.generation.retryError).title}. `}
              Retrying in {Math.max(0, Math.ceil((retryAt - now) / 1000))} s.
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
            : ` (trying again: ${failureOf(compaction.retryError).title})`}
        </p>
      ))}
      {live.compactionFailure === undefined ? null : (
        <Notice tone="warning">
          Summarizing older messages failed.{" "}
          {failureWords(live.compactionFailure.error)}
        </Notice>
      )}
      {/* A stopped answer already says so under it, and Continue is the message box's main button. */}
      {live.failure !== undefined &&
      !live.busy &&
      live.failure.reason !== "aborted" &&
      !(errorShown && live.failure.reason === "model_error") ? (
        <ErrorGroupRow
          group={{
            count: 1,
            ...(live.failure.reason === "model_error" &&
            live.failure.detail !== undefined
              ? failureOf(live.failure.detail)
              : {
                  kind: "unknown",
                  title: `Failed: ${failureText(live.failure.reason)}`,
                }),
            text: live.failure.detail ?? failureText(live.failure.reason),
          }}
          onRetry={onRetry}
        />
      ) : null}
    </>
  );
}
