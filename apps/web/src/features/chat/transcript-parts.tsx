// The small parts of a transcript: thinking, errors, notices, drawn pictures.

import type { Item, Text } from "@workstation/protocol";
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import { AlertTriangleIcon, BrainIcon, FileDiffIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Output } from "@/features/panel/outputs.ts";
import { imageUrl, MessageImages } from "./MessageImages";

/** The pictures an agent drew in a turn, shown in the conversation itself rather than folded away with its steps. */
export function DrawnPictures({
  items,
  conversationId,
}: {
  items: readonly Item[];
  conversationId: number | undefined;
}) {
  if (conversationId === undefined) return null;
  const urls = items.flatMap((item) =>
    item.kind === "toolResult" && item.name === "generate_image"
      ? Array.from({ length: item.images ?? 0 }, (_, n) =>
          imageUrl(conversationId, item.id, n),
        )
      : [],
  );
  return urls.length === 0 ? null : (
    <MessageImages urls={urls} alt="Picture" align="start" />
  );
}

/** The trace's content, without its guide line: grouping comes from the indent alone. */
export const TRACE_BODY = "border-l-0 pl-6 ml-0";

export function Thinking({ text }: { text: string }) {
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
export function ErrorBlock({ text }: { text: string }) {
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

export function Notice({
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

export function More({ text, onMore }: { text: Text; onMore: () => void }) {
  if (!text.truncated) return null;
  return (
    <Button variant="link" size="xs" onClick={onMore} className="mx-1 mb-1">
      Show all {text.length.toLocaleString()} characters
    </Button>
  );
}

/** Durable's reasons a run ended without an answer, in words. */
export function failureText(reason: string): string {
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
export function ChangeCard({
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
