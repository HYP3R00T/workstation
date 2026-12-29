// A table whose headings sort it.
import {
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workstation/ui";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useState } from "react";
import { type Cell, isNumeric, type Order, sorted } from "./sort.ts";

export function SortableTable({
  columns,
  rows,
}: {
  columns: readonly string[];
  rows: readonly (readonly Cell[])[];
}) {
  const [order, setOrder] = useState<Order>();
  const numeric = columns.map((_, at) => isNumeric(rows, at));
  // Up, down, then as the agent wrote it.
  const turn = (column: number) =>
    setOrder((now) =>
      now?.column !== column
        ? { column, down: false }
        : now.down
          ? undefined
          : { column, down: true },
    );
  return (
    <div className="max-h-96 overflow-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((name, at) => {
              const on = order?.column === at;
              return (
                <TableHead
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column is its position
                  key={at}
                  aria-sort={
                    !on ? "none" : order.down ? "descending" : "ascending"
                  }
                  className={cn(numeric[at] && "text-right")}
                >
                  <button
                    type="button"
                    onClick={() => turn(at)}
                    className="inline-flex items-center gap-1 rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {name}
                    {!on ? null : order.down ? (
                      <ArrowDownIcon className="size-3" />
                    ) : (
                      <ArrowUpIcon className="size-3" />
                    )}
                  </button>
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted(rows, order).map((row, line) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
            <TableRow key={line}>
              {columns.map((_, at) => (
                <TableCell
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column is its position
                  key={at}
                  className={cn(
                    numeric[at]
                      ? "text-right tabular-nums"
                      : "whitespace-normal",
                  )}
                >
                  {typeof row[at] === "number"
                    ? row[at].toLocaleString()
                    : row[at]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
