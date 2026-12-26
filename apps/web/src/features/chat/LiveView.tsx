// The answer being written, and the messages waiting for it.

import {
  type AskAnswer,
  failureOf,
  failureWords,
  type Live,
} from "@workstation/protocol";
import { Hint, IconButton, Spinner } from "@workstation/ui";
import { CornerDownRightIcon, ListPlusIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { unsent } from "@/state/prefill.ts";
import { failureText } from "@/state/run-state.ts";
import { AgentMessage } from "./AgentTurn.tsx";
import { AskCard } from "./AskCard.tsx";
import { LONG_TEXT } from "./activity.ts";
import { ErrorGroupRow } from "./ErrorGroupRow.tsx";
import { Notice } from "./transcript-parts.tsx";

/** Messages waiting to go in, just above the box: steering ones join the work, queued ones wait for the answer. */
export function QueuedMessages({
  queued,
  onWithdraw,
}: {
  queued: Live["queued"];
  onWithdraw: (submissionId: number) => void;
}) {
  const ownerQueue = unsent(queued);
  if (ownerQueue.length === 0) return null;
  return (
    <ul
      aria-label="Waiting to be sent"
      className="mx-auto mb-1.5 flex w-full max-w-3xl flex-col gap-1 px-4"
    >
      {ownerQueue.map((item) => (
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
