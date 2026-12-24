// A bar or line chart from an agent's numbers. The same numbers can be read as a table.
import { Chart } from "@workstation/parts/chart";
import type { CardOf } from "@workstation/protocol";
import { IconButton } from "@workstation/ui";
import { ChartColumnIcon, TableIcon } from "lucide-react";
import { useState } from "react";
import { SortableTable } from "./SortableTable.tsx";

export function ChartCard({ card }: { card: CardOf<"chart"> }) {
  const [table, setTable] = useState(false);
  const { labels, series, unit } = card;
  return (
    <>
      <header className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 font-medium">
          {card.title}
          {unit === undefined ? null : (
            <span className="font-normal text-muted-foreground"> · {unit}</span>
          )}
        </h3>
        <IconButton
          label={table ? "Show the chart" : "Show as a table"}
          className="-mt-1 -mr-1 text-muted-foreground"
          onClick={() => setTable(!table)}
        >
          {table ? <ChartColumnIcon /> : <TableIcon />}
        </IconButton>
      </header>
      {table ? (
        <SortableTable
          columns={["", ...series.map((item) => item.name)]}
          rows={labels.map((label, at) => [
            label,
            ...series.map((item) => item.values[at] ?? ""),
          ])}
        />
      ) : (
        <Chart
          label={`${card.title}. Shown as a table with the button above.`}
          labels={labels}
          series={series}
          kind={card.chart ?? "bar"}
        />
      )}
    </>
  );
}
