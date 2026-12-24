// The screens: the board, and the calendar of its cards with a date. Both open a card beside them. The widget: what
// comes next, for Home.
import { Board as Columns } from "@workstation/parts/board";
import { Calendar } from "@workstation/parts/calendar";
import type {
  StudioScreenProps,
  StudioWebContext,
} from "@workstation/studio-api";
import {
  Button,
  DialogShell,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorLine,
  IconButton,
  Input,
} from "@workstation/ui";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  EllipsisIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { arranged, type Card, type Column, upcoming } from "../core/cards.ts";
import { ctx, dateWords, setContext, useBoard, useSelected } from "./ctx.ts";
import { Details } from "./Details.tsx";

type State = ReturnType<typeof useBoard>;
type Board = NonNullable<State["board"]>;
const TINTS = [1, 2, 3, 4, 5, 6] as const;

/** A screen, with the open card beside it. */
function Page({
  screen,
  state,
  open,
  children,
}: {
  screen: string;
  state: State;
  open: string | undefined;
  children(board: Board, card: Card | undefined): ReactNode;
}) {
  const { board, problem, run, change } = state;
  const card = board?.cards.find(({ id }) => String(id) === open);
  useSelected(card);
  if (board === undefined)
    return <ErrorLine className="p-6">{problem}</ErrorLine>;
  return (
    <div className="@container relative flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <ErrorLine>{problem}</ErrorLine>
        <div className="min-h-0 flex-1">{children(board, card)}</div>
      </div>
      {card === undefined ? null : (
        <Details
          key={card.id}
          card={card}
          columns={board.columns}
          onChange={(changes) => change(card.id, changes)}
          onRemove={() => {
            void run("remove_card", { id: card.id });
            ctx.open(screen);
          }}
          onClose={() => ctx.open(screen)}
        />
      )}
    </div>
  );
}

/** A field that adds what is typed when Enter is pressed, and stays for the next one. */
function Add({
  label,
  onAdd,
  onLeave,
}: {
  label: string;
  onAdd(title: string): Promise<boolean>;
  /** Left with nothing in it. Given, the field takes the keyboard at once. */
  onLeave?(): void;
}) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "") return;
        void onAdd(text).then((added) => added && setText(""));
      }}
    >
      <Input
        aria-label={label}
        placeholder={label}
        value={text}
        autoFocus={onLeave !== undefined}
        onBlur={() => text.trim() === "" && onLeave?.()}
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  );
}

function ColumnMenu({
  column,
  index,
  board,
  run,
}: {
  column: Column;
  index: number;
  board: Board;
  run: State["run"];
}) {
  const [title, setTitle] = useState<string>();
  const { id } = column;
  const set = (changes: Record<string, unknown>) =>
    run("set_column", { id, ...changes });
  const items = [
    ["Rename", PencilIcon, false, () => setTitle(column.title)],
    [
      "Move left",
      ArrowLeftIcon,
      index === 0,
      () => void set({ index: index - 1 }),
    ],
    [
      "Move right",
      ArrowRightIcon,
      index === board.columns.length - 1,
      () => void set({ index: index + 1 }),
    ],
    [
      "Remove",
      Trash2Icon,
      board.cards.some((card) => card.column === id),
      () => void set({ remove: true }),
    ],
  ] as const;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton label={`Change ${column.title}`}>
              <EllipsisIcon />
            </IconButton>
          }
        />
        <DropdownMenuContent align="end" className="w-44">
          {items.map(([label, Icon, disabled, onClick]) => (
            <DropdownMenuItem key={label} disabled={disabled} onClick={onClick}>
              <Icon />
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DialogShell
        open={title !== undefined}
        onClose={() => setTitle(undefined)}
        title="Rename the column"
        submitDisabled={(title ?? "").trim() === ""}
        onSubmit={async () => {
          if (await set({ title })) setTitle(undefined);
        }}
      >
        <Input
          aria-label="Title"
          value={title ?? ""}
          onChange={(event) => setTitle(event.target.value)}
        />
      </DialogShell>
    </>
  );
}

function BoardScreen({ params }: StudioScreenProps) {
  const state = useBoard();
  const { run, change } = state;
  const [adding, setAdding] = useState(false);
  return (
    <Page screen="board" state={state} open={params.card}>
      {(board, open) => (
        <div className="flex h-full gap-3">
          <Columns
            className="min-w-0 flex-1"
            columns={board.columns.map(({ id, title }) => ({
              id: String(id),
              title,
            }))}
            cards={board.cards.map((card) => ({
              ...card,
              column: String(card.column),
            }))}
            selected={open?.id}
            onOpen={({ id }) => ctx.open("board", { card: String(id) })}
            onMove={({ id }, { column, index }) =>
              void change(
                id,
                { column: Number(column), index },
                arranged(board.cards, id, Number(column), index),
              )
            }
            card={(card) => (
              <span className="flex flex-col gap-1">
                {card.title}
                {card.start === undefined ? null : (
                  <span className="flex items-center gap-1 text-muted-foreground text-xs">
                    <CalendarIcon className="size-3" />
                    {dateWords(card)}
                  </span>
                )}
              </span>
            )}
            actions={(item) => {
              const index = board.columns.findIndex(
                ({ id }) => String(id) === item.id,
              );
              const column = board.columns[index];
              return column === undefined ? null : (
                <ColumnMenu
                  column={column}
                  index={index}
                  board={board}
                  run={run}
                />
              );
            }}
            foot={({ id, title }) => (
              <Add
                label={`Add to ${title}`}
                onAdd={(title) =>
                  run("add_card", { title, column: Number(id) })
                }
              />
            )}
          />
          {adding ? (
            <Add
              label="New column"
              onAdd={async (title) => {
                const added = await run("set_column", { title });
                if (added) setAdding(false);
                return added;
              }}
              onLeave={() => setAdding(false)}
            />
          ) : (
            <IconButton label="Add a column" onClick={() => setAdding(true)}>
              <PlusIcon />
            </IconButton>
          )}
        </div>
      )}
    </Page>
  );
}

function CalendarScreen({ params }: StudioScreenProps) {
  const state = useBoard();
  const { run, change } = state;
  const [wanted, setWanted] = useState<{ start: string; end: string }>();
  const [title, setTitle] = useState("");
  return (
    <Page screen="calendar" state={state} open={params.card}>
      {(board, open) => (
        <>
          <Calendar
            {...(open?.start === undefined
              ? {}
              : { day: open.start.slice(0, 10) })}
            events={board.cards.flatMap(({ id, title, start, end, column }) =>
              start === undefined
                ? []
                : {
                    id,
                    title,
                    start,
                    end,
                    color:
                      TINTS[
                        board.columns.findIndex((item) => item.id === column) %
                          TINTS.length
                      ],
                  },
            )}
            onOpen={({ id }) => ctx.open("calendar", { card: String(id) })}
            onMove={({ id }, span) =>
              void change(
                Number(id),
                span,
                board.cards.map((card) =>
                  card.id === id ? { ...card, ...span } : card,
                ),
              )
            }
            onCreate={setWanted}
          />
          <DialogShell
            open={wanted !== undefined}
            onClose={() => setWanted(undefined)}
            title="New card"
            {...(wanted === undefined
              ? {}
              : { description: dateWords(wanted) })}
            submitLabel="Add"
            submitDisabled={title.trim() === ""}
            onSubmit={async () => {
              if (!(await run("add_card", { title, ...wanted }))) return;
              setWanted(undefined);
              setTitle("");
            }}
          >
            <Input
              aria-label="Title"
              placeholder="Title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </DialogShell>
        </>
      )}
    </Page>
  );
}

function Next() {
  const { board, problem } = useBoard();
  if (board === undefined) return <ErrorLine>{problem}</ErrorLine>;
  const cards = upcoming(board).slice(0, 12);
  if (cards.length === 0)
    return <p className="text-muted-foreground text-sm">No dates ahead.</p>;
  return (
    <ul className="flex flex-col">
      {cards.map((card) => (
        <li key={card.id}>
          <Button
            variant="ghost"
            className="h-auto w-full justify-between gap-3 px-2 py-1.5 font-normal"
            onClick={() => ctx.open("calendar", { card: String(card.id) })}
          >
            <span className="truncate">{card.title}</span>
            <span className="shrink-0 text-muted-foreground text-xs">
              {dateWords(card)}
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

export default function activate(context: StudioWebContext) {
  setContext(context);
  context.screens.add({ id: "board", title: "Board", component: BoardScreen });
  context.screens.add({
    id: "calendar",
    title: "Calendar",
    component: CalendarScreen,
  });
  context.widgets.add("next", Next);
}
