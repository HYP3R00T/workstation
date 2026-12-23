// Sorting a table's rows by one column: numbers and dates by their size, text as people read it, empty cells last.
export type Value = string | number | boolean | null | undefined;
export type Order = { column: string; down: boolean };

const empty = (value: Value) =>
  value === undefined || value === null || value === "";

function compare(a: Value, b: Value): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" || typeof b === "boolean")
    return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

export function inOrder<Row>(
  rows: readonly Row[],
  order: Order | undefined,
  cellOf: (row: Row, column: string) => Value,
): readonly Row[] {
  if (order === undefined) return rows;
  return rows.toSorted((a, b) => {
    const [x, y] = [cellOf(a, order.column), cellOf(b, order.column)];
    if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y));
    return order.down ? compare(y, x) : compare(x, y);
  });
}

/** Up, down, then as the rows were given. */
export const turned = (
  order: Order | undefined,
  column: string,
): Order | undefined =>
  order?.column !== column
    ? { column, down: false }
    : order.down
      ? undefined
      : { column, down: true };

/** What was typed, as the column keeps it; undefined when it is not that. Nothing typed is null, or "" in text. */
export function typed(
  text: string,
  kind: "text" | "number" | "date" | "choice",
): Value {
  if (kind === "text" || kind === "choice") return text;
  if (text.trim() === "") return null;
  if (kind === "date")
    return /^\d{4}-\d\d-\d\d$/.test(text.trim()) ? text.trim() : undefined;
  const value = Number(text.trim().replace(/(?<=\d),(?=\d{3}\b)/g, ""));
  return Number.isFinite(value) ? value : undefined;
}
