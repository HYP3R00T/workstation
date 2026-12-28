// A question for the owner, asked with `ask_human`. The agent waits with it; only an explicit answer wakes it. Picking
// an option (by click, or its number key; Y or N for yes or no) only selects it: Submit sends it, so a stray click or key
// never commits a consequential choice. Answer later sets the one question aside: it still waits, nothing reaches the
// work, and Reopen brings it back. In a conversation of its own, a message typed instead of an answer also sets it aside.
import type {
  AskAnswer,
  AskOption,
  AskQuestion,
  FormAnswer,
} from "@workstation/protocol";
import {
  Button,
  cn,
  ErrorLine,
  IconButton,
  Input,
  Textarea,
} from "@workstation/ui";
import { ClockIcon, MessageCircleQuestionIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { useDraft } from "@/state/drafts/drafts.ts";
import { KEPT_BOX } from "@/state/drafts/typed.ts";
import { FormFields } from "./FormFields.tsx";
import { formComplete, startValues } from "./form-values.ts";
import { SecretCard } from "./SecretCard.tsx";

/** What choosing an option does to the action the question is about, in words for the card. */
const EFFECT_TEXT: Record<NonNullable<AskOption["effect"]>, string> = {
  approve: "Approves it",
  hold: "Holds it: nothing runs until you approve later",
  decline: "Declines it",
};

/** An answer that is not submitted yet. */
type Started = {
  text: string;
  picked: string[];
  yes?: boolean;
  other: string;
  form: FormAnswer;
};

export function AskCard({
  callId,
  question,
  onAnswer,
  plain = false,
  saved = false,
  onSave,
  context,
}: {
  /** The call that asks: what is filled in is kept under it, the same in every view that shows it. */
  callId: string;
  question: AskQuestion;
  /** Without its own card, inside one that already frames it (the Inbox). */
  plain?: boolean;
  /** Resolves to a problem to show, or undefined once Core took the answer. */
  onAnswer: (answer: AskAnswer) => Promise<string | undefined>;
  /** Set aside for later: shown as one line that reopens it. */
  saved?: boolean;
  /** Saves the question for later (true) or reopens it (false). Without it the card has no Answer later. */
  onSave?: (saved: boolean) => void;
  /** Where the question comes from (project, task, a link), above its title. */
  context?: ReactNode;
}) {
  const [{ text, picked, yes, other, form }, setStarted, drop] =
    useDraft<Started>(`answer:${callId}`, {
      text: "",
      picked: [],
      other: "",
      form: startValues(question.fields),
    });
  const set = (change: Partial<Started>) =>
    setStarted((now) => ({ ...now, ...change }));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const multi = question.kind === "multi";

  const reply = async (answer: AskAnswer) => {
    setSending(true);
    setProblem(undefined);
    const failed = await onAnswer(answer);
    if (failed === undefined) drop();
    setSending(false);
    setProblem(failed);
  };
  const choice = (): AskAnswer["value"] | undefined => {
    if (question.kind === "text") return text.trim() || undefined;
    if (question.kind === "confirm") return yes;
    if (question.kind === "form")
      return formComplete(question.fields, form) ? form : undefined;
    const own = other.trim();
    if (multi) {
      const all = own === "" ? picked : [...picked, own];
      return all.length > 0 ? all : undefined;
    }
    return own !== "" ? own : picked[0];
  };
  const value = choice();
  const options = question.options ?? [];
  const pick = (id: string) => {
    setStarted((now) => ({
      ...now,
      other: "",
      picked: !multi
        ? [id]
        : now.picked.includes(id)
          ? now.picked.filter((item) => item !== id)
          : [...now.picked, id],
    }));
  };
  const submit = () => {
    if (value !== undefined && !sending)
      void reply({ outcome: "answered", value });
  };
  // 1 to 9 pick an option and Y or N pick yes or no, unless the key is typed into a box. Picking never sends.
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (sending || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    if (question.kind === "form") return;
    if (target.closest("input:not([type=checkbox]), textarea") !== null) return;
    if (question.kind === "confirm") {
      const key = event.key.toLowerCase();
      if (key === "y" || key === "n") {
        event.preventDefault();
        set({ yes: key === "y" });
      }
      return;
    }
    const n = Number(event.key);
    const option = Number.isInteger(n) && n >= 1 ? options[n - 1] : undefined;
    if (option === undefined) return;
    event.preventDefault();
    pick(option.id);
  };

  if (saved)
    return (
      <div
        className={cn(
          "flex w-full items-center gap-2 text-sm text-muted-foreground",
          !plain && "rounded-xl bg-muted/50 px-4 py-2",
        )}
      >
        <ClockIcon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          Saved for later: {question.title}
        </span>
        {onSave === undefined ? null : (
          <Button size="sm" variant="ghost" onClick={() => onSave(false)}>
            Reopen
          </Button>
        )}
      </div>
    );

  if (question.secret !== undefined)
    return (
      <SecretCard
        question={question}
        secret={question.secret}
        plain={plain}
        context={context}
        onAnswer={onAnswer}
      />
    );

  const picked1 = (id: string) => picked.includes(id);
  return (
    <section
      aria-label={`Question: ${question.title}`}
      className={cn(
        "flex flex-col gap-3",
        !plain && "rounded-xl bg-muted/50 p-4",
      )}
      onKeyDown={onKey}
      {...KEPT_BOX}
    >
      <header className="flex items-start gap-2">
        <MessageCircleQuestionIcon
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {context === undefined ? null : (
            <div className="text-xs text-muted-foreground">{context}</div>
          )}
          <h3 className="font-medium">{question.title}</h3>
          {question.message === undefined ? null : (
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {question.message}
            </p>
          )}
          {question.revision === undefined ? null : (
            <p className="text-xs text-muted-foreground">
              An approval covers revision{" "}
              <code className="font-mono">{question.revision}</code> only.
            </p>
          )}
        </div>
        {onSave === undefined ? null : (
          <IconButton
            label="Answer later"
            className="-mt-1 -mr-1 shrink-0 text-muted-foreground"
            disabled={sending}
            onClick={() => onSave(true)}
          >
            <ClockIcon />
          </IconButton>
        )}
      </header>

      {question.kind === "text" ? (
        <Textarea
          value={text}
          onChange={(event) => set({ text: event.target.value })}
          placeholder="Your answer"
          aria-label="Your answer"
          rows={3}
        />
      ) : null}

      {question.kind === "form" ? (
        <FormFields
          fields={question.fields ?? []}
          values={form}
          disabled={sending}
          onChange={(form) => set({ form })}
          onSubmit={submit}
        />
      ) : null}

      {question.kind === "confirm" ? (
        <fieldset className="flex gap-1" aria-label="Yes or no">
          {[true, false].map((option) => (
            <button
              key={String(option)}
              type="button"
              aria-pressed={yes === option}
              disabled={sending}
              onClick={() => set({ yes: option })}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                yes === option
                  ? "bg-accent text-accent-foreground"
                  : "bg-background/60",
              )}
            >
              <kbd className="grid size-5 place-items-center rounded bg-muted font-sans text-[11px] text-muted-foreground">
                {option ? "Y" : "N"}
              </kbd>
              {option ? "Yes" : "No"}
            </button>
          ))}
        </fieldset>
      ) : null}

      {question.kind === "single" || multi ? (
        <fieldset className="flex flex-col gap-1">
          <legend
            className={multi ? "pb-1 text-xs text-muted-foreground" : "sr-only"}
          >
            {multi ? "Pick any number" : "Pick one"}
          </legend>
          {options.map((option, index) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={picked1(option.id)}
              disabled={sending}
              onClick={() => pick(option.id)}
              className={cn(
                "flex items-start gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                picked1(option.id)
                  ? "bg-accent text-accent-foreground"
                  : "bg-background/60",
              )}
            >
              <Key n={index} />
              <OptionText
                label={option.label}
                reason={option.reason}
                effect={option.effect}
              />
            </button>
          ))}
        </fieldset>
      ) : null}

      {(question.kind === "single" || multi) && question.allowOther ? (
        <Input
          value={other}
          onChange={(event) =>
            set({
              other: event.target.value,
              ...(multi ? {} : { picked: [] }),
            })
          }
          placeholder={
            multi ? "Another answer too" : "Or write your own answer"
          }
          aria-label="Another answer"
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
        />
      ) : null}

      <ErrorLine className="text-sm">{problem}</ErrorLine>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={sending || value === undefined}
          onClick={submit}
        >
          Submit
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          disabled={sending}
          title="Refuse what the question asks about"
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
  effect,
}: {
  label: string;
  reason?: string | undefined;
  effect?: AskOption["effect"] | undefined;
}) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-sm">{label}</span>
      {reason === undefined ? null : (
        <span className="text-xs text-muted-foreground">{reason}</span>
      )}
      {effect === undefined ? null : (
        <span className="text-xs text-muted-foreground">
          {EFFECT_TEXT[effect]}
        </span>
      )}
    </span>
  );
}
