// The pieces both instruction pages are made of, Personalization and Athena's: a section as a quiet card, an editable
// box that keeps what is being typed while something else saves, and the panel showing what an agent is told.
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  IconButton,
  InfoTip,
  Textarea,
} from "@workstation/ui";
import { FileTextIcon, LayoutListIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSavedText } from "@/state/drafts.ts";

/** What is typed in a box: the saved text until the owner starts typing, and theirs while the box has the cursor. */
export function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(saved);
  }, [saved]);
  return {
    draft,
    setDraft,
    focus: () => {
      editing.current = true;
    },
    blur: () => {
      editing.current = false;
    },
  };
}

/** One section of the instructions: its title, a note or action beside it, and its words. */
export function Part({
  title,
  action,
  quiet = false,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  /** A section written elsewhere, shown here to read. */
  quiet?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={
        quiet
          ? "grid gap-1 rounded-xl bg-muted/40 px-4 pt-3 pb-3"
          : "grid gap-1 rounded-xl bg-card px-4 pt-3 pb-2"
      }
    >
      <div className="flex h-7 items-center gap-2">
        <div className="min-w-0 flex-1 text-sm font-medium">{title}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A section's text, to read: what an agent is told, or a line saying nothing is. */
export function Said({ text, empty }: { text: string; empty: string }) {
  return text.trim() === "" ? (
    <p className="text-sm text-muted-foreground">{empty}</p>
  ) : (
    <p className="text-sm whitespace-pre-wrap">{text}</p>
  );
}

/** A section's words: a borderless box that grows with what is written, saved when the cursor leaves it. */
export function Words({
  place,
  label,
  saved,
  placeholder,
  onSave,
  onDraft,
}: {
  /** Names this text among all, to keep what is typed until it is saved. */
  place: string;
  label: string;
  saved: string;
  placeholder: string;
  onSave: (text: string) => void;
  /** What is being typed, before it is saved. */
  onDraft?: (text: string) => void;
}) {
  const { text, setText, ...leaving } = useSavedText(place, saved, onSave);
  return (
    <Textarea
      aria-label={label}
      value={text}
      maxLength={20_000}
      placeholder={placeholder}
      {...leaving}
      onChange={(event) => {
        setText(event.target.value);
        onDraft?.(event.target.value);
      }}
      className="min-h-12 resize-none border-0 bg-transparent px-0 py-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
    />
  );
}

/**
 * What an agent is told, on the right of an instructions page: a heading with a short note behind an info button, then
 * the sections as cards, or, with the button beside it, all of them as the one text the agent reads.
 */
export function Told({
  title,
  info,
  text,
  children,
}: {
  title: string;
  info: string;
  /** The sections merged, as the agent reads them. */
  text: string;
  children: ReactNode;
}) {
  const [merged, setMerged] = useState(false);
  return (
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-0">
      <div className="flex h-7 items-center gap-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <InfoTip label={`About ${title}`}>{info}</InfoTip>
        <div className="flex-1" />
        <IconButton
          label={merged ? "Show as sections" : "Show as one text"}
          aria-pressed={merged}
          onClick={() => setMerged(!merged)}
        >
          {merged ? <LayoutListIcon /> : <FileTextIcon />}
        </IconButton>
      </div>
      {merged ? (
        <CodeBlock size="sm" aria-label={title}>
          <CodeBlockActions>
            <CodeBlockCopyButton value={text} aria-label={`Copy ${title}`} />
          </CodeBlockActions>
          <CodeBlockContent wrap className="text-xs">
            {text === "" ? "Nothing yet." : text}
          </CodeBlockContent>
        </CodeBlock>
      ) : (
        children
      )}
    </div>
  );
}
