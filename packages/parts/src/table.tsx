// A table that is sorted by its headings and edited in place, like a sheet: arrows move, Enter or typing edits, Enter
// and Tab keep it, Escape does not. It draws only the rows in view, so thousands of them are fine.
import {
  cn,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workstation/ui";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  inOrder,
  type Order,
  turned,
  typed,
  type Value,
} from "./table-order.ts";

export type TableValue = Value;
export type TableOrder = Order;

export type TableColumn<Row> = {
  /** The field of a row it shows, unless `value` says otherwise. */
  id: string;
  title: string;
  /** `text` if absent. A date is "2026-12-23". */
  kind?: "text" | "number" | "date" | "check" | "choice";
  /** What a choice can be. */
  options?: readonly string[];
  /** Its cells can be edited. */
  edit?: boolean;
  /** In px. */
  width?: number;
  value?(row: Row): Value;
  /** Draws a cell its own way. */
  cell?(row: Row): ReactNode;
};

export type TableProps<Row extends { id: string | number }> = {
  /** What the table holds, for those who hear it. */
  label: string;
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  /** One cell was changed. */
  onEdit?(row: Row, column: string, value: Value): void;
  onOpen?(row: Row): void;
  /** What it is sorted by at first. */
  order?: Order;
  /** At the end of each row, such as a button that deletes it. */
  actions?(row: Row): ReactNode;
  /** Fills its place and scrolls; give the place a height. */
  className?: string;
};

const ROW = 36;
const SPARE = 8;
type Place = { row: number; column: number };

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });

function written(value: Value, kind: TableColumn<never>["kind"]): string {
  if (value === null || value === undefined) return "";
  if (kind === "number" && typeof value === "number")
    return number.format(value);
  if (kind === "date" && typeof value === "string") {
    const [year = 0, month = 1, day = 1] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString(undefined, { dateStyle: "medium" });
  }
  return String(value);
}

export function DataTable<Row extends { id: string | number }>({
  label,
  columns,
  rows,
  onEdit,
  onOpen,
  order: startOrder,
  actions,
  className,
}: TableProps<Row>) {
  const box = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState(startOrder);
  const [at, setAt] = useState<Place>({ row: 0, column: 0 });
  const [edit, setEdit] = useState<{ place: Place; text: string }>();
  const [view, setView] = useState({ from: 0, to: 40 });
  /** The keyboard is in the table, so moving the place moves the focus. */
  const active = useRef(false);

  const cellOf = (row: Row, id: string): Value => {
    const column = columns.find((item) => item.id === id);
    return column?.value === undefined
      ? (row as unknown as Record<string, Value>)[id]
      : column.value(row);
  };
  // A changed cell keeps its row where it is until the table is sorted again: a row that jumps away is lost.
  const sortedIds = useRef<{ key: string; ids: Row["id"][] }>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: columns are written anew each time, and mean the same
  const list = useMemo(() => {
    const key = `${order?.column} ${order?.down} ${rows.length}`;
    if (order !== undefined && sortedIds.current?.key === key) {
      const byId = new Map(rows.map((row) => [row.id, row]));
      const same = sortedIds.current.ids.flatMap((id) => {
        const row = byId.get(id);
        return row === undefined ? [] : [row];
      });
      if (same.length === rows.length) return same;
    }
    const next = inOrder(rows, order, cellOf);
    sortedIds.current = { key, ids: next.map(({ id }) => id) };
    return next;
  }, [rows, order]);

  const look = () => {
    const element = box.current;
    if (element === null) return;
    const from = Math.max(0, Math.floor(element.scrollTop / ROW) - SPARE);
    const to = from + Math.ceil(element.clientHeight / ROW) + SPARE * 2;
    setView((now) => (now.from === from && now.to === to ? now : { from, to }));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: it only reads the place's size
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const watch = new ResizeObserver(look);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const go = (place: Place) => {
    const to = {
      row: Math.min(list.length - 1, Math.max(0, place.row)),
      column: Math.min(columns.length - 1, Math.max(0, place.column)),
    };
    setAt(to);
    const element = box.current;
    if (element === null) return;
    const top = to.row * ROW;
    const room = element.clientHeight - ROW * 2;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top > element.scrollTop + room) element.scrollTop = top - room;
  };
  useLayoutEffect(() => {
    if (!active.current || edit !== undefined) return;
    box.current
      ?.querySelector<HTMLElement>(`[data-cell="${at.row} ${at.column}"]`)
      ?.focus({ preventScroll: true });
  });

  const editable = (column: TableColumn<Row> | undefined) =>
    column?.edit === true && onEdit !== undefined;
  const begin = (place: Place, text?: string) => {
    const row = list[place.row];
    const column = columns[place.column];
    if (row === undefined || column === undefined || !editable(column)) return;
    setAt(place);
    if (column.kind === "check")
      return onEdit?.(row, column.id, cellOf(row, column.id) !== true);
    const now = cellOf(row, column.id);
    setEdit({
      place,
      text: text ?? (now === null || now === undefined ? "" : String(now)),
    });
  };
  /** Keeps what was typed, unless it is not what the column holds. */
  const keep = (text: string, move?: Place) => {
    if (edit === undefined) return;
    const row = list[edit.place.row];
    const column = columns[edit.place.column];
    setEdit(undefined);
    if (row === undefined || column === undefined) return;
    const kind = column.kind === "check" ? "text" : (column.kind ?? "text");
    const value = typed(text, kind);
    const last = cellOf(row, column.id);
    if (
      value !== undefined &&
      value !== (last ?? (kind === "text" ? "" : null))
    )
      onEdit?.(row, column.id, value);
    if (move !== undefined) go(move);
  };

  const press = (event: KeyboardEvent<HTMLElement>, place: Place) => {
    if (event.target !== event.currentTarget) return;
    const { row, column } = place;
    const page = Math.floor((box.current?.clientHeight ?? 0) / ROW) - 2;
    const far = event.ctrlKey || event.metaKey;
    const to = {
      ArrowUp: { row: far ? 0 : row - 1, column },
      ArrowDown: { row: far ? list.length : row + 1, column },
      ArrowLeft: { row, column: column - 1 },
      ArrowRight: { row, column: column + 1 },
      PageUp: { row: row - page, column },
      PageDown: { row: row + page, column },
      Home: { row: far ? 0 : row, column: 0 },
      End: { row: far ? list.length : row, column: columns.length },
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      return go(to);
    }
    const kind = columns[column]?.kind;
    if (event.key === "Enter" || event.key === "F2" || event.key === " ") {
      event.preventDefault();
      if (editable(columns[column])) return begin(place);
      const item = list[row];
      if (item !== undefined) onOpen?.(item);
      return;
    }
    if (kind === "check" || kind === "choice" || !editable(columns[column]))
      return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const item = list[row];
      const id = columns[column]?.id;
      if (item !== undefined && id !== undefined)
        onEdit?.(item, id, kind === undefined || kind === "text" ? "" : null);
      return;
    }
    if (event.key.length === 1 && !far && !event.altKey) {
      event.preventDefault();
      begin(place, kind === "date" ? undefined : event.key);
    }
  };

  const shownRows = list.slice(view.from, view.to);
  const after = Math.max(0, list.length - view.from - shownRows.length);
  return (
    <div
      ref={box}
      onScroll={look}
      className={cn("max-h-full min-h-0 overflow-auto text-sm", className)}
    >
      <table
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: its cells are moved over and edited
        role="grid"
        aria-label={label}
        aria-rowcount={list.length + 1}
        className="w-full border-separate border-spacing-0"
        onFocus={() => {
          active.current = true;
        }}
        onBlur={(event) => {
          if (event.relatedTarget !== null) active.current = false;
        }}
      >
        <thead className="sticky top-0 z-10 bg-background">
          <tr style={{ height: ROW }}>
            {columns.map((column) => {
              const on = order?.column === column.id;
              return (
                <th
                  key={column.id}
                  aria-sort={
                    !on ? "none" : order.down ? "descending" : "ascending"
                  }
                  style={{ width: column.width }}
                  className={cn(
                    "border-b border-border px-1 text-left font-medium whitespace-nowrap",
                    column.kind === "number" && "text-right",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      sortedIds.current = undefined;
                      setOrder(turned(order, column.id));
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {column.title}
                    {!on ? null : order.down ? (
                      <ArrowDownIcon className="size-3" />
                    ) : (
                      <ArrowUpIcon className="size-3" />
                    )}
                  </button>
                </th>
              );
            })}
            {actions === undefined ? null : (
              <th className="w-0 border-b border-border" aria-label="Actions" />
            )}
          </tr>
        </thead>
        <tbody>
          {view.from === 0 ? null : (
            <tr aria-hidden style={{ height: view.from * ROW }} />
          )}
          {shownRows.map((row, n) => {
            const place = view.from + n;
            return (
              <tr
                key={row.id}
                aria-rowindex={place + 2}
                className="group hover:bg-muted/50"
                style={{ height: ROW }}
              >
                {columns.map((column, c) => {
                  const here = { row: place, column: c };
                  const editing =
                    edit?.place.row === place && edit.place.column === c;
                  const value = cellOf(row, column.id);
                  return (
                    <td
                      key={column.id}
                      data-cell={`${place} ${c}`}
                      tabIndex={at.row === place && at.column === c ? 0 : -1}
                      onKeyDown={(event) => press(event, here)}
                      onClick={() => {
                        if (editing) return;
                        setAt(here);
                        if (column.kind === "check") begin(here);
                        else if (!editable(column)) onOpen?.(row);
                      }}
                      onDoubleClick={() =>
                        column.kind === "check" || editing || begin(here)
                      }
                      className={cn(
                        "max-w-96 truncate border-b border-border/50 px-2.5 outline-none focus:shadow-[inset_0_0_0_2px_var(--ring)]",
                        column.kind === "number" && "text-right tabular-nums",
                        editing && "p-0",
                      )}
                    >
                      {!editing ? (
                        column.cell !== undefined ? (
                          column.cell(row)
                        ) : column.kind === "check" ? (
                          <Tick on={value === true} />
                        ) : (
                          written(value, column.kind)
                        )
                      ) : column.kind === "choice" ? (
                        <Choice
                          label={column.title}
                          value={edit.text}
                          options={column.options ?? []}
                          onDone={(text) =>
                            text === undefined ? setEdit(undefined) : keep(text)
                          }
                        />
                      ) : (
                        <Field
                          label={column.title}
                          kind={column.kind}
                          text={edit.text}
                          onDone={(text, by) =>
                            text === undefined
                              ? setEdit(undefined)
                              : keep(
                                  text,
                                  by === undefined
                                    ? undefined
                                    : {
                                        row: place + by.down,
                                        column: c + by.right,
                                      },
                                )
                          }
                        />
                      )}
                    </td>
                  );
                })}
                {actions === undefined ? null : (
                  <td className="border-b border-border/50 pr-1 whitespace-nowrap opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                    {actions(row)}
                  </td>
                )}
              </tr>
            );
          })}
          {after === 0 ? null : (
            <tr aria-hidden style={{ height: after * ROW }} />
          )}
        </tbody>
      </table>
    </div>
  );
}

const Tick = ({ on }: { on: boolean }) => (
  <span
    role="img"
    aria-label={on ? "Yes" : "No"}
    className={cn(
      "flex size-4 items-center justify-center rounded-[4px] border border-input",
      on && "border-primary bg-primary text-primary-foreground",
    )}
  >
    {on ? <CheckIcon className="size-3" /> : null}
  </span>
);

function Field({
  label,
  kind,
  text: start,
  onDone,
}: {
  label: string;
  kind: string | undefined;
  text: string;
  /** Without a text it was given up. */
  onDone(text?: string, move?: { down: number; right: number }): void;
}) {
  const [text, setText] = useState(start);
  const done = useRef(false);
  const end = (value?: string, move?: { down: number; right: number }) => {
    if (done.current) return;
    done.current = true;
    onDone(value, move);
  };
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: the cell was opened for typing
      autoFocus
      aria-label={label}
      type={kind === "date" ? "date" : "text"}
      inputMode={kind === "number" ? "decimal" : undefined}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => end(text)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          end();
        } else if (event.key === "Enter") {
          event.preventDefault();
          end(text, { down: event.shiftKey ? -1 : 1, right: 0 });
        } else if (event.key === "Tab") {
          event.preventDefault();
          end(text, { down: 0, right: event.shiftKey ? -1 : 1 });
        }
      }}
      className={cn(
        "h-9 w-full bg-background px-2.5 shadow-[inset_0_0_0_2px_var(--primary)] outline-none",
        kind === "number" && "text-right tabular-nums",
      )}
    />
  );
}

function Choice({
  label,
  value,
  options,
  onDone,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onDone(value?: string): void;
}) {
  return (
    <Select
      defaultOpen
      value={value}
      onValueChange={(next) => onDone(next ?? "")}
      onOpenChange={(open) => {
        if (!open) setTimeout(onDone, 0);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className="h-9 w-full rounded-none border-0"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
