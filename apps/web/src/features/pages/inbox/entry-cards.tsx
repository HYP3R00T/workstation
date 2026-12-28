// What an open entry asks of the owner: to decide a proposal or answer a question.

import type {
  Proposal,
  SpendingWait as Wait,
  Workspace,
} from "@workstation/protocol";
import { Button, StatusIcon } from "@workstation/ui";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { SpendingWait } from "@/components/SpendingWait.tsx";
import { AskCard } from "@/features/conversation/chat/questions/AskCard.tsx";
import { useConversation } from "@/features/conversation/chat/use-conversation.ts";
import { ago } from "@/lib/ago.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { decideProposal } from "@/state/workspace/inbox.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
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
      <ProposedChange proposal={proposal} />
      {proposal.because === undefined ? null : (
        <p className="text-xs text-muted-foreground">
          {`${proposal.because.kind === "failure" ? "Failed" : "Corrected"} ${proposal.because.times} times: ${proposal.because.text}`}
        </p>
      )}
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={() => decide("approve")}>
          <CheckIcon />
          {made ? "Keep" : "Approve"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => decide("reject")}>
          {made ? <Undo2Icon /> : null}
          {made ? "Undo" : "Reject"}
        </Button>
      </div>
    </div>
  );
}

/** What goes, and what comes in its place. */
export function ProposedChange({ proposal }: { proposal: Proposal }) {
  const { note, edit } = proposal;
  const gone = note?.action === "remove" ? note.text : edit?.before;
  const comes = note?.action === "add" ? note.text : edit?.after;
  return (
    <div className="overflow-hidden rounded-lg bg-muted font-mono text-xs">
      {gone === undefined ? null : (
        <pre className="bg-destructive/10 px-3 py-2 whitespace-pre-wrap">
          <span className="select-none">− </span>
          {gone}
        </pre>
      )}
      {comes === undefined ? null : (
        <pre className="bg-success/10 px-3 py-2 whitespace-pre-wrap">
          <span className="select-none">+ </span>
          {comes}
        </pre>
      )}
    </div>
  );
}

/** A spending limit, with what waits there. */
export function SpendingCard({
  wait,
  workspace,
  onOpen,
}: {
  wait: Wait;
  workspace: Workspace | undefined;
  onOpen: (conversationId: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-4">
      <SpendingWait wait={wait} />
      <ul className="flex flex-col gap-1 text-sm">
        {wait.conversations.map((id) => (
          <li key={id} className="flex items-center gap-2">
            <StatusIcon status="parked" dot />
            <button
              type="button"
              onClick={() => onOpen(id)}
              {...threadButton(id)}
              className="truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {workspace?.conversations.find((item) => item.id === id)?.title ??
                "A helper"}
            </button>
          </li>
        ))}
        {wait.others.map((name) => (
          <li key={name} className="flex items-center gap-2">
            <StatusIcon status="parked" dot />
            {name}
          </li>
        ))}
      </ul>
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
            callId={ask.callId}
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
