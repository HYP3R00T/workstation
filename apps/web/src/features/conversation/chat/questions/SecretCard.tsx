// The card for a password or a key. It has a key, a border and words that no other question has, so that an ordinary one
// cannot pass for it. What is typed is in this box alone: it is not kept as a draft, and is gone once sent.
import type { AskAnswer, AskQuestion } from "@workstation/protocol";
import { Button, cn, ErrorLine, Input } from "@workstation/ui";
import { KeyRoundIcon, LockIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

export function SecretCard({
  question,
  secret,
  plain,
  context,
  onAnswer,
}: {
  question: AskQuestion;
  secret: NonNullable<AskQuestion["secret"]>;
  plain: boolean;
  context?: ReactNode;
  onAnswer: (answer: AskAnswer) => Promise<string | undefined>;
}) {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const reply = async (answer: AskAnswer) => {
    setSending(true);
    const failed = await onAnswer(answer);
    setSending(false);
    setProblem(failed);
    if (failed === undefined) setValue("");
  };
  return (
    <form
      aria-label={`Secret: ${secret.name}`}
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-primary/40",
        plain ? "p-3" : "bg-muted/50 p-4",
      )}
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== "" && !sending)
          void reply({ outcome: "answered", value });
      }}
    >
      <header className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
          <KeyRoundIcon aria-hidden className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {context === undefined ? null : (
            <div className="text-xs text-muted-foreground">{context}</div>
          )}
          <h3 className="font-mono text-sm font-medium break-all">
            {secret.name}
          </h3>
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">
            {question.message}
          </p>
        </div>
      </header>
      <Input
        type="password"
        autoComplete="new-password"
        data-1p-ignore
        spellCheck={false}
        value={value}
        disabled={sending}
        aria-label={secret.name}
        onChange={(event) => setValue(event.target.value)}
      />
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LockIcon aria-hidden className="size-3.5 shrink-0" />
        Encrypted on this computer, for {secret.place}. The agent never sees it.
        {secret.replaces === true ? " Replaces the one there is." : ""}
      </p>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={sending || value === ""}>
          Save
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          disabled={sending}
          onClick={() => reply({ outcome: "declined" })}
        >
          Decline
        </Button>
      </div>
    </form>
  );
}
