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
import { FileChip } from "@/features/files/FileChip.tsx";
import { SelectionChip } from "@/features/studios/SelectionChip.tsx";
import { useDraft } from "@/state/drafts.ts";
import { askedPrompt } from "@/state/saved-prompts.ts";
import { CopyAction } from "./AgentTurn.tsx";
import type { Outgoing } from "./conversation-state.ts";
import { MessageImages } from "./MessageImages.tsx";
import { MarkedText, useAgentNames, useSkillNames } from "./mentions.tsx";

/** Where an edit of a message is kept while it is written. */
export const editKey = (conversation: number | undefined, item: number) =>
  `edit:${conversation}:${item}`;

export function EditableUserMessage({
  text,
  draftKey,
  onEdit,
}: {
  text: string;
  draftKey: string;
  onEdit: (text: string) => void;
}) {
  const [editing, setEditing] = useDraft<string | undefined>(
    draftKey,
    undefined,
  );
  /** Opened just now, not come back with the page. */
  const [asked, setAsked] = useState(false);
  if (editing === undefined)
    return (
      <UserMessage
        text={text}
        action={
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
    <div className="ml-auto flex w-[85%] flex-col items-end gap-2">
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

/**
 * A small icon button on a message, muted until its message is hovered so a long transcript stays calm. Its tooltip
 * names it.
 */
export function UserMessage({
  text,
  note,
  action,
  cut = false,
}: {
  text: string;
  /** The text is only the beginning of what was sent. */
  cut?: boolean;
  /** A line under it. */
  note?: ReactNode;
  /** An icon button just left of the bubble, such as Edit. */
  action?: ReactNode;
}) {
  const skillNames = useSkillNames();
  const agentNames = useAgentNames();
  const canCopy = text.trim() !== "";
  const bubble = (
    <Bubble
      variant="secondary"
      align="end"
      // A soft tint of the accent, mixed into the background, as your own messages' colour.
      className="max-w-full min-w-0 *:data-[slot=bubble-content]:bg-[color-mix(in_oklab,var(--primary)_18%,var(--background))] *:data-[slot=bubble-content]:text-foreground"
    >
      <BubbleContent className="rounded-2xl px-4 py-2.5 text-(length:--chat-text) whitespace-pre-wrap">
        <MarkedText text={text} skills={skillNames} agents={agentNames} />
      </BubbleContent>
    </Bubble>
  );
  const actions =
    !canCopy && action === undefined ? null : (
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {canCopy ? <CopyAction text={text} /> : null}
        {canCopy && !cut ? (
          <IconButton
            className="text-muted-foreground"
            label="Save as a prompt"
            onClick={() => askedPrompt.set({ text })}
          >
            <BookmarkIcon />
          </IconButton>
        ) : null}
        {action}
      </div>
    );
  // Give the percentage limit a stable containing block, independent of the
  // number of actions. The bubble can then shrink alongside them on narrow screens.
  const row = (
    <div className="flex w-full max-w-[85%] min-w-0 items-center justify-end gap-1">
      {actions}
      {bubble}
    </div>
  );
  return (
    <Message
      align="end"
      className="group items-end gap-1 data-[align=end]:flex-col"
    >
      {row}
      {note !== undefined ? <MessageFooter>{note}</MessageFooter> : null}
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
        <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
          {files.map((path) => (
            <FileChip key={path} path={path} />
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
