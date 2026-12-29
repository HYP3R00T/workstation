// A list to tick or a row of buttons. What the owner picks goes to the agent as their message, once.
import type { CardOf } from "@workstation/protocol";
import { Button, cn, ErrorLine } from "@workstation/ui";
import { CheckIcon } from "lucide-react";
import { useContext, useState } from "react";
import { CardsContext } from "./card.ts";

export function ChoiceCard({
  callId,
  card,
}: {
  callId: string;
  card: CardOf<"checklist"> | CardOf<"buttons">;
}) {
  const cards = useContext(CardsContext);
  const [ticked, setTicked] = useState<readonly string[]>(() =>
    card.items.flatMap((item) => (item.checked === true ? [item.id] : [])),
  );
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const answered = cards?.answers.get(callId);
  const chosen = answered ?? ticked;
  const closed = cards === undefined || answered !== undefined || sending;
  const send = async (ids: readonly string[]) => {
    setSending(true);
    setProblem(
      await cards?.answer(
        { callId, title: card.title, chosen: [...ids] },
        card.items.flatMap((item) =>
          ids.includes(item.id) ? [item.label] : [],
        ),
      ),
    );
    setSending(false);
  };
  if (card.kind === "buttons")
    return (
      <>
        <div className="flex flex-wrap gap-2">
          {card.items.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={answered?.includes(item.id) ? "default" : "secondary"}
              title={item.note}
              disabled={closed}
              onClick={() => void send([item.id])}
            >
              {answered?.includes(item.id) ? <CheckIcon /> : null}
              {item.label}
            </Button>
          ))}
        </div>
        <ErrorLine>{problem}</ErrorLine>
      </>
    );
  return (
    <>
      <ul className="flex flex-col">
        {card.items.map((item) => (
          <li key={item.id}>
            <label
              className={cn(
                "flex items-start gap-2.5 rounded-md px-2 py-1.5",
                !closed && "cursor-pointer hover:bg-foreground/5",
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={chosen.includes(item.id)}
                disabled={closed}
                onChange={(event) =>
                  setTicked(
                    event.target.checked
                      ? [...ticked, item.id]
                      : ticked.filter((id) => id !== item.id),
                  )
                }
              />
              <span className="flex min-w-0 flex-col">
                {item.label}
                {item.note === undefined ? null : (
                  <span className="text-xs text-muted-foreground">
                    {item.note}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <ErrorLine>{problem}</ErrorLine>
      {closed && !sending ? null : (
        <Button
          size="sm"
          className="self-start"
          disabled={sending}
          onClick={() => void send(ticked)}
        >
          Send
        </Button>
      )}
    </>
  );
}
