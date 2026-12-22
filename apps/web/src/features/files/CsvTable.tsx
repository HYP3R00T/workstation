// A CSV file as a table, its first row as the headings.
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workstation/ui";
import { parseCsv } from "@/lib/csv.ts";

const MOST_ROWS = 500;

export function CsvTable({
  text,
  separator,
}: {
  text: string;
  separator: string;
}) {
  const [head = [], ...rows] = parseCsv(text, separator);
  return (
    <div className="flex max-h-[75vh] flex-col gap-2 overflow-auto text-xs">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((name, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a column is its position
              <TableHead key={at}>{name}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, MOST_ROWS).map((row, line) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position
            <TableRow key={line}>
              {row.map((value, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a column is its position
                <TableCell key={at}>{value}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > MOST_ROWS ? (
        <p className="text-muted-foreground">
          {MOST_ROWS} of {rows.length.toLocaleString()} rows
        </p>
      ) : null}
    </div>
  );
}
