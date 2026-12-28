// Sorting a table's rows by one column: numbers as numbers, text as people read it, empty cells last.
export type Cell = string | number;
export type Order = { column: number; down: boolean };

/** The number a cell shows, such as "1,200", "45%" or "$3.50"; undefined for other text. */
export function numberIn(cell: Cell | undefined): number | undefined {
  if (typeof cell === "number") return cell;
  if (cell === undefined || !/^[$€£¥₹]?-?[\d,]*\.?\d+\s?\S{0,3}$/.test(cell))
    return undefined;
  const value = Number(cell.replace(/[^\d.-]/g, ""));
  return Number.isFinite(value) ? value : undefined;
}

const empty = (cell: Cell | undefined) => cell === undefined || cell === "";

/** Whether every filled cell of a column is a number. */
export const isNumeric = (
  rows: readonly (readonly Cell[])[],
  column: number,
): boolean =>
  rows.some((row) => !empty(row[column])) &&
  rows.every(
    (row) => empty(row[column]) || numberIn(row[column]) !== undefined,
  );

export function sorted<T extends readonly Cell[]>(
  rows: readonly T[],
  order: Order | undefined,
): readonly T[] {
  if (order === undefined) return rows;
  const { column, down } = order;
  const numeric = isNumeric(rows, column);
  return rows.toSorted((a, b) => {
    const [x, y] = [a[column], b[column]];
    if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y));
    const by = numeric
      ? (numberIn(x) ?? 0) - (numberIn(y) ?? 0)
      : String(x).localeCompare(String(y), undefined, { numeric: true });
    return down ? -by : by;
  });
}
