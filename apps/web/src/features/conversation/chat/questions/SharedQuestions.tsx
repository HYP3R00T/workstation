// The owner's questions as Core shares them (`Workspace.questions`): one record per waiting call, the same in every view
// that shows it. Athena shows the projects' questions near her composer and a compact Saved questions list; a worker's
// conversation shows the question that answers its wait. Every view answers and saves through the same call, so a
// question saved in one is saved in all, and a card left open elsewhere shows the question as settled.
import {
  ANSWERED_BY,
  type QuestionInfo,
  type Workspace,
} from "@workstation/protocol";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Hint,
  StatusIcon,
} from "@workstation/ui";
import { ChevronRightIcon, ClockIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { AskCard } from "./AskCard.tsx";

/** How long a settled question stays as a line where it was answered, so a second view sees what happened. */
const SETTLED_SHOWN_MS = 120_000;

const settledText = (info: QuestionInfo): string => {
  const resolution = info.resolution;
  const by = resolution?.by;
  const from = by === undefined ? "" : ` · ${ANSWERED_BY[by.client]}`;
  switch (resolution?.outcome) {
    case "answered":
      return `Answered: ${resolution.label ?? ""}${from}`;
    case "declined":
      return `Declined${from}`;
    case "discuss":
      return "Set aside for a reply in the chat";
    default:
      return "No longer waiting";
  }
};

/** Where a question comes from, with a link to the conversation the owner may want to read first. */
function Origin({
  info,
  onOpen,
}: {
  info: QuestionInfo;
  onOpen?: ((id: number) => void) | undefined;
}) {
  const target =
    info.question.link?.conversationId ?? info.origin.conversationId;
  const label =
    info.question.link?.label ??
    (info.origin.kind === "coordinator" ? "Lead" : info.origin.title);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      {info.projectName === undefined ? null : (
        <span className="font-medium text-foreground">{info.projectName}</span>
      )}
      {onOpen === undefined ? (
        <span className="truncate">{label}</span>
      ) : (
        <button
          type="button"
          onClick={() => onOpen(target)}
          className="truncate rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {label}
        </button>
      )}
      {info.question.link?.path === undefined ? null : (
        <code className="truncate font-mono">{info.question.link.path}</code>
      )}
    </span>
  );
}

/** One shared question: its card while it waits, one line once saved or settled. */
function SharedQuestion({
  info,
  onOpen,
}: {
  info: QuestionInfo;
  onOpen?: ((id: number) => void) | undefined;
}) {
  const signedInAt = info.resolution?.by?.signedInAt;
  if (info.state === "resolved")
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-xl bg-muted/50 px-4 py-2 text-sm text-muted-foreground"
      >
        <StatusIcon
          status={info.resolution?.outcome === "answered" ? "done" : "stopped"}
          dot
        />
        <Hint
          label={
            signedInAt === undefined
              ? undefined
              : `Signed in ${new Date(signedInAt).toLocaleString()}`
          }
          render={<span className="min-w-0 flex-1 truncate" />}
        >
          {info.title} · {settledText(info)}
        </Hint>
      </p>
    );
  return (
    <AskCard
      callId={info.callId}
      question={info.question}
      context={<Origin info={info} onOpen={onOpen} />}
      saved={info.state === "saved"}
      onSave={(saved) =>
        void workspaceApi.saveQuestion(info.conversationId, info.callId, saved)
      }
      onAnswer={(answer) =>
        workspaceApi.answerQuestion(info.conversationId, info.callId, answer)
      }
    />
  );
}

function useNow(every: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

const recentlySettled = (info: QuestionInfo, now: number) =>
  info.state === "resolved" &&
  (info.resolution?.at ?? 0) > now - SETTLED_SHOWN_MS;

/** A project's question, or one a worker waits on: the decisions Athena surfaces. Her own questions show in her chat. */
function coordinatedQuestions(
  workspace: Workspace | undefined,
): QuestionInfo[] {
  return (workspace?.questions ?? []).filter(
    (item) =>
      item.conversationId !== workspace?.coordinator &&
      (item.projectId !== undefined || item.origin.kind !== "conversation"),
  );
}

/**
 * Athena's view of the projects' decisions, beside her composer: each waiting one as a card, each just settled as a
 * line, and the saved ones in a compact Saved questions list that reopens them.
 */
export function AthenaQuestions({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen?: ((id: number) => void) | undefined;
}) {
  const now = useNow(15_000);
  const all = coordinatedQuestions(workspace);
  const shown = all.filter(
    (item) => item.state === "pending" || recentlySettled(item, now),
  );
  const saved = all.filter((item) => item.state === "saved");
  if (shown.length === 0 && saved.length === 0) return null;
  return (
    <div className="mx-auto flex max-h-[45%] w-full max-w-[760px] shrink-0 flex-col gap-2 overflow-y-auto px-5 py-2">
      {shown.map((info) => (
        <SharedQuestion key={info.key} info={info} onOpen={onOpen} />
      ))}
      {saved.length === 0 ? null : (
        <SavedQuestions saved={saved} onOpen={onOpen} />
      )}
    </div>
  );
}

/** The questions set aside with Answer later: still waiting, nothing sent. Reopen brings one back as a card. */
function SavedQuestions({
  saved,
  onOpen,
}: {
  saved: QuestionInfo[];
  onOpen?: ((id: number) => void) | undefined;
}) {
  return (
    <Collapsible>
      <section aria-label="Saved questions" className="flex flex-col gap-1">
        <CollapsibleTrigger className="group flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 transition-transform group-data-panel-open:rotate-90"
          />
          <ClockIcon aria-hidden className="size-3.5" />
          Saved questions ({saved.length})
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="flex flex-col gap-0.5 pt-1">
            {saved.map((info) => (
              <li
                key={info.key}
                className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1 truncate">{info.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  <Origin info={info} onOpen={onOpen} />
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void workspaceApi.saveQuestion(
                      info.conversationId,
                      info.callId,
                      false,
                    )
                  }
                >
                  Reopen
                </Button>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

/**
 * In a worker's conversation: the question its coordinator asked the owner for it, answered here or anywhere else. In
 * the coordinator's: the questions it asked for its workers without waiting on them, which no live call carries. In every
 * conversation: its own that were just answered, and what answered them.
 */
export function WorkerQuestions({
  workspace,
  conversationId,
  onOpen,
}: {
  workspace: Workspace | undefined;
  conversationId: number;
  onOpen?: ((id: number) => void) | undefined;
}) {
  const now = useNow(15_000);
  const linked = (workspace?.questions ?? []).filter(
    (item) =>
      (item.worker?.conversationId === conversationId ||
        (item.conversationId === conversationId &&
          (item.detached === true || item.resolution?.by !== undefined))) &&
      (item.state !== "resolved" || recentlySettled(item, now)),
  );
  if (linked.length === 0) return null;
  return (
    <div className="mx-auto flex w-full max-w-[760px] shrink-0 flex-col gap-2 px-5 py-2">
      {linked.map((info) => (
        <SharedQuestion key={info.key} info={info} onOpen={onOpen} />
      ))}
    </div>
  );
}
