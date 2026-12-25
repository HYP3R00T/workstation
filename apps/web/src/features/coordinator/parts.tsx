// The pieces the coordinator's instructions are made of: a section as a quiet card, and an editable box that keeps what
// is being typed while something else saves.
import { Textarea } from "@workstation/ui";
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
