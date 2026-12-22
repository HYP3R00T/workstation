// A bar or line chart from an agent's numbers. One series of bars is a list of bars with their values; the rest is drawn
// over one axis with a value readout under the pointer. The same numbers can be read as a table.
import type { CardOf } from "@workstation/protocol";
import { IconButton } from "@workstation/ui";
import { ChartColumnIcon, TableIcon } from "lucide-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { SortableTable } from "./SortableTable.tsx";
import { labelEvery, shortNumber, ticksFor } from "./scale.ts";

type Chart = CardOf<"chart">;

/** The most bars a list of them has; more are drawn over an axis. */
const LIST = 30;
const HEIGHT = 220;
const TOP = 10;
const BOTTOM = 24;

const color = (series: number) => `var(--series-${series + 1})`;

export function ChartCard({ card }: { card: Chart }) {
  const [table, setTable] = useState(false);
  const { labels, series, unit } = card;
  const kind = card.chart ?? "bar";
  const only = series.length === 1 ? series[0] : undefined;
  const list =
    kind === "bar" &&
    labels.length <= LIST &&
    only?.values.every((value) => (value ?? 0) >= 0) === true;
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
      ) : list ? (
        <BarList labels={labels} values={only.values} />
      ) : (
        <>
          {series.length < 2 ? null : (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {series.map((item, at) => (
                <li key={item.name} className="flex items-center gap-1.5">
                  <Mark at={at} />
                  {item.name}
                </li>
              ))}
            </ul>
          )}
          <Plot card={card} kind={kind} />
        </>
      )}
    </>
  );
}

const Mark = ({ at }: { at: number }) => (
  <span
    aria-hidden
    className="size-2.5 shrink-0 rounded-[3px]"
    style={{ background: color(at) }}
  />
);

function BarList({
  labels,
  values,
}: {
  labels: readonly string[];
  values: readonly (number | null)[];
}) {
  const most = Math.max(...values.map((value) => value ?? 0)) || 1;
  return (
    <ul className="grid grid-cols-[fit-content(40%)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
      {labels.map((label, at) => {
        const value = values[at] ?? null;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: labels may repeat
          <li key={at} className="contents">
            <span className="truncate" title={label}>
              {label}
            </span>
            <span className="h-4">
              <span
                className="block h-full rounded-r-[4px]"
                style={{
                  width: `${((value ?? 0) / most) * 100}%`,
                  background: color(0),
                }}
              />
            </span>
            <span className="text-right text-muted-foreground tabular-nums">
              {value === null ? "–" : shortNumber(value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const watch = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

function Plot({ card, kind }: { card: Chart; kind: "bar" | "line" }) {
  const [ref, width] = useWidth();
  const [at, setAt] = useState<number>();
  const { labels, series } = card;
  const all = series.flatMap(({ values }) =>
    values.filter((value) => value !== null),
  );
  const low = Math.min(...all);
  const high = Math.max(...all);
  // Bars start at zero; a line may show a range far from it.
  const ticks =
    all.length === 0
      ? [0, 1]
      : kind === "bar" || (low >= 0 && low < high / 2)
        ? ticksFor(Math.min(0, low), Math.max(0, high))
        : ticksFor(low, high);
  const [bottom = 0, top = 1] = [ticks[0], ticks.at(-1)];
  const names = ticks.map(shortNumber);
  const left = Math.max(...names.map((name) => name.length)) * 7 + 10;
  const inner = Math.max(1, width - left);
  const band = inner / labels.length;
  const x = (index: number) => left + band * (index + 0.5);
  const y = (value: number) =>
    TOP + (HEIGHT - TOP - BOTTOM) * (1 - (value - bottom) / (top - bottom));
  const zero = y(Math.min(Math.max(0, bottom), top));
  const every = labelEvery(labels, inner);
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const from = event.clientX - event.currentTarget.getBoundingClientRect().x;
    setAt(
      Math.min(
        labels.length - 1,
        Math.max(0, Math.floor((from - left) / band)),
      ),
    );
  };
  return (
    <div ref={ref} className="relative" style={{ height: HEIGHT }}>
      {width === 0 ? null : (
        <svg
          role="img"
          aria-label={`${card.title}. Shown as a table with the button above.`}
          width={width}
          height={HEIGHT}
          onPointerMove={point}
          onPointerLeave={() => setAt(undefined)}
          className="block text-[11px]"
        >
          {ticks.map((tick, index) => (
            <g key={tick}>
              <line
                x1={left}
                x2={width}
                y1={y(tick)}
                y2={y(tick)}
                className={
                  tick === 0 ? "stroke-foreground/25" : "stroke-foreground/8"
                }
              />
              <text
                x={left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground tabular-nums"
              >
                {names[index]}
              </text>
            </g>
          ))}
          {labels.map((label, index) =>
            index % every !== 0 ? null : (
              <text
                // biome-ignore lint/suspicious/noArrayIndexKey: labels may repeat
                key={index}
                x={x(index)}
                y={HEIGHT - 6}
                textAnchor="middle"
                className="fill-muted-foreground"
              >
                {label}
              </text>
            ),
          )}
          {at === undefined ? null : kind === "bar" ? (
            <rect
              x={left + band * at}
              y={TOP}
              width={band}
              height={HEIGHT - TOP - BOTTOM}
              className="fill-foreground/5"
            />
          ) : (
            <line
              x1={x(at)}
              x2={x(at)}
              y1={TOP}
              y2={HEIGHT - BOTTOM}
              className="stroke-foreground/25"
            />
          )}
          {kind === "bar"
            ? series.map((item, n) => (
                <Bars
                  key={item.name}
                  values={item.values}
                  at={(index) => {
                    const room = Math.min(band * 0.8, 28 * series.length);
                    return x(index) - room / 2 + (room / series.length) * n;
                  }}
                  thick={
                    Math.min(band * 0.8, 28 * series.length) / series.length
                  }
                  y={y}
                  zero={zero}
                  fill={color(n)}
                />
              ))
            : series.map((item, n) => (
                <Line
                  key={item.name}
                  values={item.values}
                  x={x}
                  y={y}
                  stroke={color(n)}
                  at={at}
                />
              ))}
        </svg>
      )}
      {at === undefined ? null : (
        <div
          className="pointer-events-none absolute top-0 z-10 flex min-w-28 flex-col gap-0.5 rounded-md bg-popover px-2.5 py-1.5 text-xs shadow-md"
          style={
            x(at) > width / 2
              ? { right: width - x(at) + 10 }
              : { left: x(at) + 10 }
          }
        >
          <span className="text-muted-foreground">{labels[at]}</span>
          {series.map((item, n) => (
            <span key={item.name} className="flex items-center gap-1.5">
              {series.length < 2 ? null : (
                <>
                  <Mark at={n} />
                  <span className="flex-1">{item.name}</span>
                </>
              )}
              <strong className="ml-auto pl-3 font-medium tabular-nums">
                {item.values[at]?.toLocaleString() ?? "–"}
              </strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Bars({
  values,
  at,
  thick,
  y,
  zero,
  fill,
}: {
  values: readonly (number | null)[];
  at: (index: number) => number;
  thick: number;
  y: (value: number) => number;
  zero: number;
  fill: string;
}) {
  // A gap between neighbours, unless they are too thin to spare it.
  const width = Math.max(1, thick - (thick > 5 ? 2 : 0));
  return values.map((value, index) => {
    if (value === null || value === 0) return null;
    const end = y(value);
    const tall = Math.abs(end - zero);
    const r = Math.min(4, width / 2, tall);
    const away = end < zero ? 1 : -1;
    const x = at(index);
    return (
      <path
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position
        key={index}
        fill={fill}
        d={`M${x},${zero}V${end + r * away}Q${x},${end} ${x + r},${end}H${x + width - r}Q${x + width},${end} ${x + width},${end + r * away}V${zero}Z`}
      />
    );
  });
}

function Line({
  values,
  x,
  y,
  stroke,
  at,
}: {
  values: readonly (number | null)[];
  x: (index: number) => number;
  y: (value: number) => number;
  stroke: string;
  at: number | undefined;
}) {
  // A missing value breaks the line.
  let pen = false;
  const d = values
    .map((value, index) => {
      if (value === null) {
        pen = false;
        return "";
      }
      const step = `${pen ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
      pen = true;
      return step;
    })
    .join("");
  const lone = values.flatMap((value, index) =>
    value !== null &&
    (index === at ||
      ((values[index - 1] ?? null) === null &&
        (values[index + 1] ?? null) === null))
      ? [{ index, value }]
      : [],
  );
  return (
    <>
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {lone.map(({ index, value }) => (
        <circle
          key={index}
          cx={x(index)}
          cy={y(value)}
          r={4}
          fill={stroke}
          className="stroke-background"
          strokeWidth={2}
        />
      ))}
    </>
  );
}
