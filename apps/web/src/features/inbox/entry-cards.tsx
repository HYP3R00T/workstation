// What an open entry asks of the owner: to decide a proposal or answer a question.

import type { Proposal } from "@workstation/protocol";
import { Button, Kbd, StatusIcon } from "@workstation/ui";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { AskCard } from "@/features/chat/AskCard.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { decideProposal } from "./inbox.ts";
import { type Entry, proposalTitle } from "./inbox-entries.ts";

/**
 * A proposed change: what it changes and why, approved or rejected here. Approving applies it at once. One Core made
 * already (`auto`) is kept or reverted instead.
 */
export function ProposalCard({
  proposal,
  now,
  onDone,
}: {
  proposal: Proposal;
  now: number;
  onDone: () => void;
}) {
  const decide = (decision: "approve" | "reject") =>
    void decideProposal(proposal.id, decision).then(onDone);
  const made = proposal.auto === true;
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-4">
      <div className="flex items-center gap-2 text-sm">
        <StatusIcon status={made ? "done" : "waiting"} />
        <span className="font-medium">{proposalTitle(proposal)}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {ago(proposal.createdAt, now)}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{proposal.reason}</p>
      <pre className="rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap">
        {`${proposal.note.action === "add" ? "+" : "−"} ${proposal.note.text}`}
      </pre>
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={() => decide("approve")}>
          <CheckIcon />
          {made ? "Keep" : "Approve"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => decide("reject")}>
          {made ? <Undo2Icon /> : null}
          {made ? "Revert" : "Reject"}
        </Button>
      </div>
    </div>
  );
}

/** A question waiting in a thread: its options here, answered without leaving the Inbox. */
export function Question({
  entry,
  now,
  onDone,
}: {
  entry: Entry;
  now: number;
  onDone: () => void;
}) {
  const conversation = useConversation(
    entry.conversationId,
    "workstation.outbox.inbox",
  );
  const held = entry.question;
  const asks =
    held === undefined
      ? (conversation.live.asks ?? [])
      : [{ callId: held.callId, question: held.question }];
  const saved = new Set(
    (conversation.workspace?.questions ?? []).flatMap((item) =>
      item.conversationId === entry.conversationId && item.state === "saved"
        ? [item.callId]
        : [],
    ),
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{entry.from}</span>
        <span className="truncate">for {entry.title}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-md bg-warning/12 px-2 py-0.5 text-warning">
          <StatusIcon status="waiting" dot />
          Needs you · {ago(entry.at, now)}
        </span>
      </div>
      {asks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {conversation.status === "connecting"
            ? "Reading the question…"
            : entry.line}
        </p>
      ) : (
        asks.map((ask) => (
          <AskCard
            plain
            key={ask.callId}
            question={ask.question}
            onAnswer={async (answer) => {
              const problem =
                held === undefined
                  ? await conversation.answer(ask.callId, answer)
                  : await workspaceApi.answerQuestion(
                      held.conversationId,
                      held.callId,
                      answer,
                    );
              if (problem === undefined) onDone();
              return problem;
            }}
            saved={
              held === undefined
                ? saved.has(ask.callId)
                : held.state === "saved"
            }
            onSave={(next) =>
              void workspaceApi.saveQuestion(
                entry.conversationId,
                ask.callId,
                next,
              )
            }
          />
        ))
      )}
    </div>
  );
}

export function Keys({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
      <span className="ml-0.5">{label}</span>
    </span>
  );
}
