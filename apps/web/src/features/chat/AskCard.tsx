// A question the agent asked with `ask_human`, waiting for the owner. The agent waits with it; the answer, a decline
// or "let's discuss" wakes it. Messages typed meanwhile queue behind the question. A single choice answers on click
// (or its number key); a multiple choice or a written answer is sent with Answer. A note rides along when opened.
import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import { Button, cn, Input, Textarea } from "@workstation/ui";
import { MessageCircleQuestionIcon, StickyNoteIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

export function AskCard({
  question,
  onAnswer,
  plain = false,
}: {
  question: AskQuestion;
  /** Without its own card, inside one that already frames it (the Inbox). */
  plain?: boolean;
  /** Resolves to a problem to show, or undefined once Core took the answer. */
  onAnswer: (answer: AskAnswer) => Promise<string | undefined>;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const multi = question.kind === "multi";

  const reply = async (answer: AskAnswer) => {
    setSending(true);
    setProblem(undefined);
    const trimmed = note.trim();
    const failed = await onAnswer(
      trimmed === "" ? answer : { ...answer, note: trimmed },
    );
    setSending(false);
    setProblem(failed);
  };
  const choice = (): AskAnswer["value"] | undefined => {
    if (question.kind === "text") return text.trim() || undefined;
    const own = other.trim();
    if (multi) {
      const all = own === "" ? picked : [...picked, own];
      return all.length > 0 ? all : undefined;
    }
    return own !== "" ? own : picked[0];
  };
  const value = choice();
  const options = question.options ?? [];
  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  // 1 to 9 pick an option (answering a single choice, ticking a multiple one), and Y or N answer a confirm, unless
  // the key is typed into a box.
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (sending || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input:not([type=checkbox]), textarea") !== null) return;
    if (question.kind === "confirm") {
      const key = event.key.toLowerCase();
      if (key === "y" || key === "n") {
        event.preventDefault();
        void reply({ outcome: "answered", value: key === "y" });
      }
      return;
    }
    const n = Number(event.key);
    const option = Number.isInteger(n) && n >= 1 ? options[n - 1] : undefined;
    if (option === undefined) return;
    event.preventDefault();
    if (question.kind === "single")
      void reply({ outcome: "answered", value: option.id });
    else if (multi) toggle(option.id);
  };

  return (
    <section
      aria-label="Question from the agent"
      className={cn(
        "flex flex-col gap-3",
        !plain && "rounded-xl bg-muted/50 p-4",
      )}
      onKeyDown={onKey}
    >
      <header className="flex items-start gap-2">
        <MessageCircleQuestionIcon
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">{question.title}</h3>
          {question.message === undefined ? null : (
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {question.message}
            </p>
          )}
        </div>
      </header>

      {question.kind === "text" ? (
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Your answer"
          aria-label="Your answer"
          rows={3}
        />
      ) : null}

      {question.kind === "single" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Pick one</legend>
          {options.map((option, index) => (
            <button
              key={option.id}
              type="button"
              disabled={sending}
              onClick={() =>
                void reply({ outcome: "answered", value: option.id })
              }
              className="flex items-start gap-2.5 rounded-lg bg-background/60 px-3 py-2 text-left outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Key n={index} />
              <OptionText label={option.label} reason={option.reason} />
            </button>
          ))}
        </fieldset>
      ) : null}

      {multi ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Pick any</legend>
          {options.map((option, index) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 hover:bg-muted"
            >
              <input
                type="checkbox"
                className="mt-1 accent-primary"
                checked={picked.includes(option.id)}
                onChange={() => toggle(option.id)}
              />
              <OptionText label={option.label} reason={option.reason} />
              <span className="flex-1" />
              <Key n={index} />
            </label>
          ))}
        </fieldset>
      ) : null}

      {(question.kind === "single" || multi) && question.allowOther ? (
        <Input
          value={other}
          onChange={(event) => setOther(event.target.value)}
          placeholder={
            multi ? "Another answer too" : "Or write your own answer"
          }
          aria-label="Another answer"
          onKeyDown={(event) => {
            if (event.key === "Enter" && value !== undefined)
              void reply({ outcome: "answered", value });
          }}
        />
      ) : null}

      {noteOpen ? (
        <Input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="A note that goes with your answer"
          aria-label="Note for the agent"
          autoFocus
        />
      ) : null}

      {problem === undefined ? null : (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {question.kind === "confirm" ? (
          <>
            <Button
              size="sm"
              disabled={sending}
              onClick={() => reply({ outcome: "answered", value: true })}
            >
              Yes
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={sending}
              onClick={() => reply({ outcome: "answered", value: false })}
            >
              No
            </Button>
          </>
        ) : question.kind === "single" && other.trim() === "" ? null : (
          <Button
            size="sm"
            disabled={sending || value === undefined}
            onClick={() =>
              value === undefined
                ? undefined
                : reply({ outcome: "answered", value })
            }
          >
            Answer
          </Button>
        )}
        {noteOpen ? null : (
          <Button
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => setNoteOpen(true)}
          >
            <StickyNoteIcon />
            Add a note
          </Button>
        )}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          disabled={sending}
          onClick={() => reply({ outcome: "discuss" })}
        >
          Discuss
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={sending}
          onClick={() => reply({ outcome: "declined" })}
        >
          Decline
        </Button>
      </div>
    </section>
  );
}

/** The number key that picks an option, shown beside it. */
function Key({ n }: { n: number }) {
  if (n > 8) return <span className="w-5 shrink-0" />;
  return (
    <kbd className="mt-0.5 grid size-5 shrink-0 place-items-center rounded bg-muted font-sans text-[11px] text-muted-foreground tabular-nums">
      {n + 1}
    </kbd>
  );
}

function OptionText({
  label,
  reason,
}: {
  label: string;
  reason?: string | undefined;
}) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-sm">{label}</span>
      {reason === undefined ? null : (
        <span className="text-xs text-muted-foreground">{reason}</span>
      )}
    </span>
  );
}
