// The owner's message in the transcript, with its pictures, and editing it into a new conversation.

import type { StudioSelection } from "@workstation/protocol";
import {
  Bubble,
  BubbleContent,
  Button,
  IconButton,
  Message,
  MessageFooter,
  Textarea,
} from "@workstation/ui";
import { BookmarkIcon, PencilIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { SelectionChip } from "@/features/apps/studios/SelectionChip.tsx";
import type { Outgoing } from "@/features/conversation/chat/conversation-state.ts";
import {
  MarkedText,
  useAgentNames,
  useSkillNames,
} from "@/features/conversation/chat/mentions/mentions.tsx";
import { FileChip } from "@/features/conversation/files/FileChip.tsx";
import { useDraft } from "@/state/drafts/drafts.ts";
import { askedPrompt } from "@/state/settings/saved-prompts.ts";
import { FoldedText } from "./FoldedText.tsx";
import { MessageImages } from "./MessageImages.tsx";
import { CopyAction } from "./TurnFooter.tsx";

/** How wide the owner's side gets: nearly all of a narrow pane, less of a wide one, where a line would get too long. */
const OWN_WIDTH = "max-w-[95%] @lg/chat:max-w-[85%]";

/** Where an edit of a message is kept while it is written. */
export const editKey = (conversation: number | undefined, item: number) =>
  `edit:${conversation}:${item}`;

export function EditableUserMessage({
  text,
  draftKey,
  note,
  onEdit,
  onMore,
}: {
  text: string;
  draftKey: string;
  note?: ReactNode;
  /** Absent while it cannot be edited, as while the agent works. */
  onEdit?: ((text: string) => void) | undefined;
  onMore?: (() => void) | undefined;
}) {
  const [editing, setEditing] = useDraft<string | undefined>(
    draftKey,
    undefined,
  );
  /** Opened just now, not come back with the page. */
  const [asked, setAsked] = useState(false);
  if (onEdit === undefined || editing === undefined)
    return (
      <UserMessage
        text={text}
        note={note}
        onMore={onMore}
        action={
          onEdit === undefined ? undefined : (
            <IconButton
              className="text-muted-foreground"
              label="Edit (opens a new branch)"
              onClick={() => {
                setAsked(true);
                setEditing(text);
              }}
            >
              <PencilIcon />
            </IconButton>
          )
        }
      />
    );
  const save = () => {
    const edited = editing.trim();
    if (edited === "" || edited === text.trim()) return setEditing(undefined);
    setEditing(undefined);
    onEdit(edited);
  };
  return (
    <div
      className={`ml-auto flex w-full flex-col items-end gap-2 ${OWN_WIDTH}`}
    >
      <Textarea
        value={editing}
        autoFocus={asked}
        aria-label="Edit message"
        onChange={(event) => setEditing(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setEditing(undefined);
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          }
        }}
        className="min-h-20 text-(length:--chat-text)"
      />
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setEditing(undefined)}>
          Cancel
        </Button>
        <Button size="sm" onClick={save}>
          Send edit
        </Button>
      </div>
    </div>
  );
}

/** The owner's words: folded when long, with what can be done with them in a row under them. */
export function UserMessage({
  text,
  note,
  action,
  onMore,
}: {
  text: string;
  /** Loads the rest: the text is only the beginning of what was sent. */
  onMore?: (() => void) | undefined;
  /** A word beside the actions. */
  note?: ReactNode;
  /** An icon button after Copy and Save, such as Edit. */
  action?: ReactNode;
}) {
  const skillNames = useSkillNames();
  const agentNames = useAgentNames();
  // Never half of what was sent.
  const whole = text.trim() !== "" && onMore === undefined;
  return (
    <Message
      align="end"
      className="group items-end gap-1 data-[align=end]:flex-col"
    >
      <Bubble
        variant="secondary"
        align="end"
        // A soft tint of the accent, mixed into the background, as your own messages' colour.
        className={`${OWN_WIDTH} *:data-[slot=bubble-content]:bg-[color-mix(in_oklab,var(--primary)_18%,var(--background))] *:data-[slot=bubble-content]:text-foreground`}
      >
        <BubbleContent className="rounded-[18px] px-4 py-2.5 text-(length:--chat-text) whitespace-pre-wrap">
          <FoldedText onOpen={onMore}>
            <MarkedText text={text} skills={skillNames} agents={agentNames} />
          </FoldedText>
        </BubbleContent>
      </Bubble>
      {/* As high with a note as with buttons, and before they show, so nothing moves. Most of it lies in the gap. */}
      <MessageFooter className="-mb-3 min-h-7 gap-0.5 px-0">
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          {whole ? (
            <>
              <CopyAction text={text} />
              <IconButton
                className="text-muted-foreground"
                label="Save as a prompt"
                onClick={() => askedPrompt.set({ text })}
              >
                <BookmarkIcon />
              </IconButton>
            </>
          ) : null}
          {action}
        </div>
        {note === undefined ? null : (
          <span className="flex min-w-0 px-2">{note}</span>
        )}
      </MessageFooter>
    </Message>
  );
}

export function Pending({ message }: { message: Outgoing }) {
  const note = message.state === "sending" ? "Sending…" : "Sent";
  const { images = [], files = [], selection } = message.attachments ?? {};
  return (
    <Carried
      urls={images.map(
        (image) => `data:${image.mimeType};base64,${image.data}`,
      )}
      files={files.map((file) => file.name)}
      selection={selection}
    >
      <UserMessage text={message.text || " "} note={note} />
    </Carried>
  );
}

/** A message under the pictures and files it carries. */
export function Carried({
  urls,
  files,
  selection,
  children,
}: {
  urls: readonly string[];
  files: readonly string[];
  selection?: StudioSelection | undefined;
  children: ReactNode;
}) {
  if (urls.length + files.length === 0 && selection === undefined)
    return children;
  return (
    <div className="flex flex-col items-end gap-1">
      {selection === undefined ? null : <SelectionChip selection={selection} />}
      {urls.length === 0 ? null : <MessageImages urls={urls} />}
      {files.length === 0 ? null : (
        <div className={`flex flex-wrap justify-end gap-2 ${OWN_WIDTH}`}>
          {files.map((path) => (
            <FileChip key={path} path={path} />
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
