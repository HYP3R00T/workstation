// A question the agent asked with `ask_human`, waiting for the owner. The agent waits with it; the answer, a decline
// or "let's discuss" wakes it. Messages typed meanwhile queue behind the question.
import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import { MessageCircleQuestionIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

export function AskCard({
  question,
  onAnswer,
}: {
  question: AskQuestion;
  /** Resolves to a problem to show, or undefined once Core took the answer. */
  onAnswer: (answer: AskAnswer) => Promise<string | undefined>;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [note, setNote] = useState("");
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

  return (
    <section
      aria-label="Question from the agent"
      className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4"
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

      {question.kind === "single" || multi ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">{multi ? "Pick any" : "Pick one"}</legend>
          {(question.options ?? []).map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
            >
              <input
                type={multi ? "checkbox" : "radio"}
                name="ask-option"
                className="mt-1 accent-primary"
                checked={picked.includes(option.id)}
                onChange={(event) => {
                  if (!multi) {
                    setPicked([option.id]);
                    setOther("");
                  } else
                    setPicked((current) =>
                      event.target.checked
                        ? [...current, option.id]
                        : current.filter((id) => id !== option.id),
                    );
                }}
              />
              <span className="flex flex-col">
                <span className="text-sm">{option.label}</span>
                {option.reason === undefined ? null : (
                  <span className="text-xs text-muted-foreground">
                    {option.reason}
                  </span>
                )}
              </span>
            </label>
          ))}
          {question.allowOther ? (
            <Input
              value={other}
              onChange={(event) => {
                setOther(event.target.value);
                if (!multi) setPicked([]);
              }}
              placeholder="Other"
              aria-label="Another answer"
              className="mt-1"
            />
          ) : null}
        </fieldset>
      ) : null}

      <Input
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Note (optional)"
        aria-label="Note for the agent"
      />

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
        ) : (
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
