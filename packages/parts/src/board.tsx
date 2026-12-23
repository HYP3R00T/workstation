// A board: columns of cards that are dragged from one to another, or moved with Shift and the arrow keys. It draws the
// cards it is given, in their order, and tells where one was put; keeping that is up to the screen.
import { cn } from "@workstation/ui";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { startDrag } from "./drag.ts";
import { MOVE_KEYS, useKeptFocus } from "./focus.ts";

export type BoardColumn = { id: string; title: string };
/** What a card needs; it may have more, for `card` to draw. */
export type BoardCard = { id: string | number; column: string; title: string };

export type BoardProps<Card extends BoardCard> = {
  columns: readonly BoardColumn[];
  /** In the order they stand in their columns. */
  cards: readonly Card[];
  /** It was put in `column`, before the card that is at `index` among that column's others. */
  onMove(card: Card, to: { column: string; index: number }): void;
  onOpen?(card: Card): void;
  /** The card that is selected. */
  selected?: Card["id"] | undefined;
  /** What a card shows; its title if absent. */
  card?(card: Card): ReactNode;
  /** Beside a column's title, such as a button that adds a card. */
  actions?(column: BoardColumn): ReactNode;
  /** Below a column's cards, such as a field for a new one. */
  foot?(column: BoardColumn): ReactNode;
  className?: string;
};

type Place = { column: string; index: number };

export function Board<Card extends BoardCard>({
  columns,
  cards,
  onMove,
  onOpen,
  selected,
  card: draw = (card) => card.title,
  actions,
  foot,
  className,
}: BoardProps<Card>) {
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ card: Card; to: Place }>();
  const [said, setSaid] = useState("");
  const keepFocus = useKeptFocus(root, "data-board-focus");
  const others = (column: string, but: Card["id"]) =>
    cards.filter((card) => card.column === column && card.id !== but);
  const placeOf = (card: Card): Place => ({
    column: card.column,
    index: cards
      .filter((item) => item.column === card.column)
      .findIndex((item) => item.id === card.id),
  });

  /** The place under the pointer: past every card whose middle is above it. */
  const placeAt = (x: number, y: number): Place | undefined => {
    for (const column of root.current?.querySelectorAll<HTMLElement>(
      "[data-board-column]",
    ) ?? []) {
      const box = column.getBoundingClientRect();
      if (x < box.left || x > box.right) continue;
      let index = 0;
      for (const card of column.querySelectorAll("[data-board-card]")) {
        const { top, height } = card.getBoundingClientRect();
        if (height > 0 && y > top + height / 2) index += 1;
      }
      return { column: column.dataset.boardColumn ?? "", index };
    }
    return undefined;
  };

  const move = (card: Card, to: Place) => {
    const from = placeOf(card);
    if (to.column === from.column && to.index === from.index) return;
    const column = columns.find(({ id }) => id === to.column)?.title;
    setSaid(`${card.title}: ${column}, ${to.index + 1}`);
    onMove(card, to);
  };

  const press = (event: KeyboardEvent, card: Card) => {
    if (event.key === "Enter" && onOpen !== undefined) {
      event.preventDefault();
      return onOpen(card);
    }
    if (!event.shiftKey || !event.key.startsWith("Arrow")) return;
    event.preventDefault();
    keepFocus(card.id);
    const from = placeOf(card);
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const index = from.index + (event.key === "ArrowUp" ? -1 : 1);
      if (index >= 0 && index <= others(card.column, card.id).length)
        move(card, { ...from, index });
      return;
    }
    const at = columns.findIndex((column) => column.id === card.column);
    const next = columns[at + (event.key === "ArrowLeft" ? -1 : 1)];
    if (next === undefined) return;
    const last = others(next.id, card.id).length;
    move(card, { column: next.id, index: Math.min(from.index, last) });
  };

  const body = (card: Card, moving = false) => (
    <div
      className={cn(
        "rounded-lg bg-background px-3 py-2 text-left text-sm shadow-xs ring-1 ring-foreground/10 select-none",
        moving && "cursor-grabbing opacity-70 shadow-md ring-2 ring-ring",
        selected === card.id && "ring-2 ring-primary",
      )}
    >
      {draw(card)}
    </div>
  );

  return (
    <div
      ref={root}
      className={cn(
        "flex h-full min-h-0 items-start gap-3 overflow-x-auto",
        className,
      )}
    >
      {columns.map((column) => {
        const own = cards.filter((card) => card.column === column.id);
        const here = drag?.to.column === column.id ? drag : undefined;
        let passed = 0;
        return (
          <section
            key={column.id}
            aria-label={column.title}
            data-board-column={column.id}
            className="flex max-h-full w-72 shrink-0 flex-col rounded-xl bg-muted/60"
          >
            <header className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4 text-sm">
              <h2 className="truncate font-medium">{column.title}</h2>
              <span className="flex-1 text-xs text-muted-foreground tabular-nums">
                {own.length}
              </span>
              {actions?.(column)}
            </header>
            <ul className="flex min-h-12 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
              {own.map((card) => {
                const dragged = drag?.card.id === card.id;
                const before =
                  here !== undefined && !dragged && passed === here.to.index;
                if (!dragged) passed += 1;
                return (
                  <Fragment key={card.id}>
                    {before ? <li>{body(here.card, true)}</li> : null}
                    {/* The dragged card stays, hidden: a finger's drag ends when the element it began on goes. */}
                    <li
                      hidden={dragged}
                      {...(dragged ? {} : { "data-board-card": card.id })}
                    >
                      {/* biome-ignore lint/a11y/useSemanticElements: a card may hold buttons of its own */}
                      <div
                        role="button"
                        tabIndex={0}
                        data-board-focus={card.id}
                        aria-label={card.title}
                        aria-keyshortcuts={MOVE_KEYS}
                        aria-pressed={selected === card.id}
                        className="cursor-grab rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={() => onOpen?.(card)}
                        onKeyDown={(event) =>
                          event.target === event.currentTarget &&
                          press(event, card)
                        }
                        onPointerDown={(event) => {
                          if (
                            (event.target as Element).closest(
                              "button, a, input, textarea, select",
                            ) !== null
                          )
                            return;
                          let to = placeOf(card);
                          startDrag(event, {
                            begin: () => setDrag({ card, to }),
                            move: ({ x, y }) => {
                              to = placeAt(x, y) ?? to;
                              setDrag({ card, to });
                            },
                            end: (kept) => {
                              setDrag(undefined);
                              if (kept) move(card, to);
                            },
                          });
                        }}
                      >
                        {body(card)}
                      </div>
                    </li>
                  </Fragment>
                );
              })}
              {here !== undefined && here.to.index >= passed ? (
                <li>{body(here.card, true)}</li>
              ) : null}
            </ul>
            {foot === undefined ? null : (
              <div className="px-2 pb-2">{foot(column)}</div>
            )}
          </section>
        );
      })}
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}
