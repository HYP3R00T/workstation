// What the app gives the screens, and the board as they read it.
import type { StudioWebContext } from "@workstation/studio-api";
import { useEffect, useState } from "react";
import type { Board, Card, Changes } from "../core/cards.ts";

/** Set once in `activate`; the screens read it when they draw. */
export let ctx: StudioWebContext;
export const setContext = (context: StudioWebContext): void => {
  ctx = context;
};

/** The board as it is now. A change made here shows at once, and goes back when it is refused. */
export function useBoard() {
  const { data, error } = ctx.api.use<Board>("/board");
  const [ahead, setAhead] = useState<readonly Card[]>();
  const [problem, setProblem] = useState<string>();
  // What came back holds the change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: with each new reading
  useEffect(() => setAhead(undefined), [data]);
  const run = async (
    action: string,
    args: Record<string, unknown>,
    cards?: readonly Card[],
  ): Promise<boolean> => {
    setAhead(cards);
    setProblem(undefined);
    try {
      await ctx.actions.run(action, args);
      return true;
    } catch (reason) {
      setAhead(undefined);
      setProblem(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  };
  return {
    board: data && { ...data, cards: ahead ?? data.cards },
    problem: problem ?? error,
    run,
    change: (id: number, changes: Changes, cards?: readonly Card[]) =>
      run("change_card", { id, ...changes }, cards),
  };
}

/** "This" in a message is the open card. */
export function useSelected(card: Card | undefined): void {
  const { id, title } = card ?? {};
  useEffect(() => {
    if (id === undefined || title === undefined) ctx.select();
    else ctx.select({ label: title, detail: `card ${id} of the board` });
  }, [id, title]);
}

/** A card's date in a few words. */
export function dateWords({ start, end }: Pick<Card, "start" | "end">): string {
  if (start === undefined) return "";
  const timed = start.includes("T");
  const format = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(timed ? { hour: "numeric", minute: "2-digit" } : {}),
  });
  const date = (text: string) =>
    new Date(text.includes("T") ? text : `${text}T00:00`);
  return end === undefined
    ? format.format(date(start))
    : format.formatRange(date(start), date(end));
}
