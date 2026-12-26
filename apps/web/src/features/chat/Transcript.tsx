// One item of a transcript, and what shows before there are any.

import {
  type Item,
  type MessageSource,
  OWN_WIDGET,
} from "@workstation/protocol";
import {
  Skeleton,
  StatusIcon,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import { LayoutGridIcon, ScrollTextIcon } from "lucide-react";
import { Logo } from "@/components/Logo.tsx";
import { ActivityMessage } from "./ActivityMessage.tsx";
import { AgentTurn } from "./AgentTurn.tsx";
import { imageUrl } from "./MessageImages.tsx";
import { More, TRACE_BODY } from "./transcript-parts.tsx";
import {
  Carried,
  EditableUserMessage,
  editKey,
  UserMessage,
} from "./UserMessage.tsx";
import { standsAlone } from "./work-groups.ts";

export function LoadingTranscript() {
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

export function EmptyConversation() {
  return (
    <div className="flex flex-col items-center gap-3 py-[18vh] text-center">
      <Logo size={40} className="text-muted-foreground" />
      <h2 className="text-2xl font-medium">What shall we work on?</h2>
    </div>
  );
}

/** Under a message on the owner's side that a studio or a widget sent: it is no word of theirs, and approves nothing. */
function SentBy({ source }: { source: MessageSource }) {
  const kind = source.id?.startsWith(OWN_WIDGET) ? "widget" : "studio";
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-normal">
      <LayoutGridIcon className="size-3.5 shrink-0" />
      <span className="truncate">
        {source.name === undefined
          ? `Sent by a ${kind}`
          : `Sent by the ${kind} ${source.name}`}
      </span>
    </span>
  );
}

export function ItemView({
  item,
  conversationId,
  loadFull,
  onBranch,
  onOpen,
}: {
  item: Item;
  /** For the images a message carries. */
  conversationId?: number | undefined;
  loadFull: (id: number) => Promise<void>;
  /** Fork at this item; with text, edit this user message in a fork. Absent while the agent works. */
  onBranch?: (at: number, edited?: string) => void;
  onOpen?: (id: number) => void;
}) {
  switch (item.kind) {
    case "user": {
      const urls =
        item.images === undefined || conversationId === undefined
          ? []
          : Array.from({ length: item.images }, (_, n) =>
              imageUrl(conversationId, item.id, n),
            );
      const files = item.files ?? [];
      const onMore = item.text.truncated ? () => loadFull(item.id) : undefined;
      if (item.from?.source.kind === "studio")
        return (
          <Carried urls={urls} files={files}>
            <UserMessage
              text={item.text.text}
              onMore={onMore}
              note={<SentBy source={item.from.source} />}
            />
          </Carried>
        );
      if (item.from !== undefined && item.from.trust !== "owner")
        return (
          <ActivityMessage
            text={item.text.text}
            from={item.from}
            visible={standsAlone(item)}
          >
            <Carried urls={urls} files={files}>
              {null}
            </Carried>
            <More text={item.text} onMore={() => loadFull(item.id)} />
          </ActivityMessage>
        );
      if (urls.length + files.length > 0 || item.selection !== undefined)
        return (
          <Carried urls={urls} files={files} selection={item.selection}>
            {item.text.text === "" ? null : (
              <UserMessage text={item.text.text} onMore={onMore} />
            )}
          </Carried>
        );
      return (
        <EditableUserMessage
          text={item.text.text}
          draftKey={editKey(conversationId, item.id)}
          onMore={onMore}
          onEdit={
            onBranch === undefined ||
            item.text.truncated ||
            item.card !== undefined
              ? undefined
              : (edited) => onBranch(item.id, edited)
          }
        />
      );
    }
    case "assistant":
    case "toolResult":
      return (
        <AgentTurn
          conversationId={conversationId}
          items={[item]}
          loadFull={loadFull}
          {...(onBranch === undefined ? {} : { onBranch })}
        />
      );
    case "note":
      if (item.projectUpdate !== undefined) {
        const { project, outcome, task, summary, conversationId } =
          item.projectUpdate;
        return (
          <div className="flex flex-col gap-1 border-l-2 border-border pl-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <StatusIcon
                status={outcome === "blocked" ? "waiting" : "done"}
                dot
              />
              {onOpen === undefined ? (
                project
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(conversationId)}
                  className="rounded-sm text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {project}
                </button>
              )}
              <span>{outcome === "blocked" ? "Blocked" : "Done"}</span>
            </div>
            <p className="text-sm">
              <strong>{task}</strong> · {summary}
            </p>
          </div>
        );
      }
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
