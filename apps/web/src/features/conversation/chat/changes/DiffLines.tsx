// The lines of a change, and comments on them.
import {
  Button,
  cn,
  ErrorLine,
  IconButton,
  Spinner,
  Textarea,
} from "@workstation/ui";
import { MessageSquarePlusIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { useDraft } from "@/state/drafts/drafts.ts";
import { prefillComposer } from "@/state/drafts/prefill.ts";
import {
  commentsMessage,
  type DiffLine,
  type LineComment,
  numbered,
} from "./line-comments.ts";

/** The comments made in one dialog. */
export type Comments = {
  all: readonly LineComment[];
  /** Sets the comment at its line; an empty one goes. */
  put: (comment: LineComment) => void;
  /** They are in the message now. */
  drop: () => void;
};

const NONE: readonly LineComment[] = [];

/** The comments on one change, kept until they are in a message. `of` names the change. */
export function useComments(of: string): Comments {
  const [all, setAll, drop] = useDraft(`comments:${of}`, NONE);
  return {
    all,
    drop,
    put: (comment) =>
      setAll((now) => [
        ...now.filter(
          (one) => one.path !== comment.path || one.at !== comment.at,
        ),
        ...(comment.text === "" ? [] : [comment]),
      ]),
  };
}

/** Puts the comments in the message box, for the owner to send. */
export function SendComments({
  comments,
  about,
  onDone,
}: {
  comments: Comments;
  about: string;
  onDone: () => void;
}) {
  const count = comments.all.length;
  if (count === 0) return null;
  return (
    <Button
      size="sm"
      onClick={() => {
        prefillComposer(commentsMessage(about, comments.all));
        comments.drop();
        onDone();
      }}
    >
      <MessageSquarePlusIcon />
      {count === 1 ? "Add comment" : `Add ${count} comments`} to message
    </Button>
  );
}

export function DiffLines({
  url,
  path,
  comments,
}: {
  url: string;
  path: string;
  comments: Comments;
}) {
  const { value, failed } = useFetched<{ diff?: string }>(url);
  if (failed)
    return <ErrorLine className="px-3 py-2">It cannot be shown.</ErrorLine>;
  if (value === undefined) return <Spinner className="mx-auto my-3" />;
  if (!value.diff)
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {value.diff === undefined ? "Not text." : "No lines changed."}
      </p>
    );
  return <Lines diff={value.diff} path={path} comments={comments} />;
}

const COLOURS: Record<string, string> = {
  "+": "bg-success/10 text-success",
  "-": "bg-destructive/10 text-destructive",
  "@": "text-muted-foreground",
};

/** The lines of a difference, as git writes them; with `comments` each can be commented on. */
export function Lines({
  diff,
  path = "",
  comments,
}: {
  diff: string;
  path?: string;
  comments?: Comments;
}) {
  const [writing, setWriting] = useState<number>();
  const lines = numbered(diff);
  const first = lines.findIndex(({ line }) => line !== undefined);
  return (
    <div className="max-h-96 overflow-auto rounded-md bg-muted/40 py-2 font-mono text-xs leading-5">
      <div className="w-max min-w-full">
        {lines.map((line, at) => {
          const made = comments?.all.find(
            (one) =>
              one.path === path && one.at === at && one.code === line.text,
          );
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a read diff never move
            <div key={at}>
              <Line
                line={line}
                isFirst={at === first}
                onPick={comments && (() => setWriting(at))}
              />
              {comments === undefined || line.line === undefined ? null : (
                <Note
                  text={made?.text}
                  writing={writing === at}
                  onWrite={() => setWriting(at)}
                  onEnd={(text) => {
                    setWriting(undefined);
                    if (text !== undefined)
                      comments.put({
                        ...{ path, at, text },
                        ...{ code: line.text, line: line.line ?? 0 },
                      });
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The arrow keys go from line to line, so that Tab passes the whole file at once. */
function step(event: KeyboardEvent<HTMLButtonElement>): void {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (by === undefined) return;
  event.preventDefault();
  const lines = [
    ...(event.currentTarget.parentElement?.parentElement?.querySelectorAll<HTMLButtonElement>(
      "[data-line]",
    ) ?? []),
  ];
  lines[lines.indexOf(event.currentTarget) + by]?.focus();
}

function Line({
  line: { text, line },
  isFirst,
  onPick,
}: {
  line: DiffLine;
  isFirst: boolean;
  onPick: (() => void) | undefined;
}) {
  const look = cn("block w-full px-3 whitespace-pre", COLOURS[text[0] ?? ""]);
  const shown = text === "" ? " " : text;
  if (onPick === undefined || line === undefined)
    return <span className={look}>{shown}</span>;
  return (
    <button
      type="button"
      data-line
      tabIndex={isFirst ? 0 : -1}
      aria-label={`Comment on line ${line}: ${text}`}
      onClick={() => {
        // Marking text to copy is no wish to comment.
        if (window.getSelection()?.isCollapsed !== false) onPick();
      }}
      onKeyDown={step}
      className={cn(
        look,
        "cursor-pointer text-left outline-none select-text hover:brightness-110 hover:outline-1 hover:-outline-offset-1 hover:outline-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      )}
    >
      {shown}
    </button>
  );
}

/** What the owner wrote under a line, or is writing. */
function Note({
  text,
  writing,
  onWrite,
  onEnd,
}: {
  text: string | undefined;
  writing: boolean;
  onWrite: () => void;
  /** With the text to keep, or without to leave it as it was. */
  onEnd: (text?: string) => void;
}) {
  if (writing)
    return (
      <Textarea
        autoFocus
        defaultValue={text}
        aria-label="Comment"
        placeholder="Comment"
        rows={2}
        onBlur={(event) => onEnd(event.currentTarget.value.trim())}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onEnd(event.currentTarget.value.trim());
          } else if (event.key === "Escape") {
            // Only the comment ends, not the dialog.
            event.stopPropagation();
            onEnd();
          }
        }}
        className="sticky left-3 my-1 min-h-0 w-[min(32rem,80vw)] bg-background font-sans text-sm"
      />
    );
  if (text === undefined) return null;
  return (
    <div className="sticky left-3 my-1 flex w-[min(32rem,80vw)] items-start gap-1 rounded-md bg-background py-1 pr-1 pl-3 font-sans text-sm">
      <button
        type="button"
        onClick={onWrite}
        className="min-w-0 flex-1 cursor-pointer text-left break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {text}
      </button>
      <IconButton label="Remove comment" onClick={() => onEnd("")}>
        <XIcon />
      </IconButton>
    </div>
  );
}
