// Charts: bars, side by side or stacked, lines and areas over one axis, with the values under the pointer or the arrow
// keys. A few bars of one series are drawn as a list with their numbers. Series take the app's six colours in order.
import { cn } from "@workstation/ui";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { labelEvery, shortNumber, ticksFor } from "./scale.ts";

export type ChartSeries = {
  name: string;
  /** One for each label; null where there is none. */
  values: readonly (number | null)[];
};
export type ChartKind = "bar" | "stacked" | "line" | "area";

export type ChartProps = {
  /** What it shows, for those who hear it; a heading is up to the screen. */
  label: string;
  /** Along the bottom: names, or days in order. */
  labels: readonly string[];
  /** Six at most. */
  series: readonly ChartSeries[];
  /** `bar` if absent. */
  kind?: ChartKind;
  /** In px. */
  height?: number;
  className?: string;
};

/** The most bars a list of them has; more are drawn over an axis. */
const LIST = 30;
const TOP = 10;
const BOTTOM = 24;

const color = (series: number) => `var(--series-${series + 1})`;

export function Chart({
  label,
  labels,
  series: given,
  kind = "bar",
  height = 220,
  className,
}: ChartProps) {
  const series = given.slice(0, 6);
  const only = series.length === 1 ? series[0] : undefined;
  if (
    kind === "bar" &&
    labels.length <= LIST &&
    only?.values.every((value) => (value ?? 0) >= 0)
  )
    return (
      <BarList labels={labels} values={only.values} className={className} />
    );
  return (
    <div className={cn("flex flex-col gap-2", className)}>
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
      <Plot {...{ label, labels, series, kind, height }} />
    </div>
  );
}

/** A line the size of a word, for the course of a number beside it. */
export function Sparkline({
  values,
  label,
  className,
}: {
  values: readonly number[];
  label: string;
  className?: string;
}) {
  const low = Math.min(...values);
  const range = Math.max(...values) - low || 1;
  const points = values
    .map(
      (value, at) =>
        `${(at / Math.max(1, values.length - 1)) * 100},${22 - ((value - low) / range) * 20}`,
    )
    .join(" ");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className={cn("h-6 w-24", className)}
    >
      <polyline
        points={points}
        fill="none"
        stroke={color(0)}
        strokeWidth={2}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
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
  className,
}: {
  labels: readonly string[];
  values: readonly (number | null)[];
  className: string | undefined;
}) {
  const most = Math.max(...values.map((value) => value ?? 0)) || 1;
  return (
    <ul
      className={cn(
        "grid grid-cols-[fit-content(40%)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm",
        className,
      )}
    >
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

/** Each value on top of those of the series before it. */
export function stack(
  series: readonly ChartSeries[],
): { from: number; to: number }[][] {
  const sums: number[] = [];
  return series.map(({ values }) =>
    values.map((value, at) => {
      const from = sums[at] ?? 0;
      const to = from + Math.max(0, value ?? 0);
      sums[at] = to;
      return { from, to };
    }),
  );
}

function Plot({
  label,
  labels,
  series,
  kind,
  height: HEIGHT,
}: {
  label: string;
  labels: readonly string[];
  series: readonly ChartSeries[];
  kind: ChartKind;
  height: number;
}) {
  const [ref, width] = useWidth();
  const [at, setAt] = useState<number>();
  const stacked = kind === "stacked" ? stack(series) : undefined;
  const all =
    stacked?.at(-1)?.map(({ to }) => to) ??
    series.flatMap(({ values }) => values.filter((value) => value !== null));
  const low = Math.min(...all);
  const high = Math.max(...all);
  // Bars start at zero; a line may show a range far from it.
  const ticks =
    all.length === 0
      ? [0, 1]
      : kind !== "line" || (low >= 0 && low < high / 2)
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
          aria-label={label}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys read its values
          tabIndex={0}
          onKeyDown={(event) => {
            const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (by === undefined) return;
            event.preventDefault();
            const from = at ?? (by > 0 ? -1 : labels.length);
            setAt(Math.min(labels.length - 1, Math.max(0, from + by)));
          }}
          onBlur={() => setAt(undefined)}
          width={width}
          height={HEIGHT}
          onPointerMove={point}
          onPointerLeave={() => setAt(undefined)}
          className="block rounded-md text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          {at === undefined ? null : kind === "bar" || kind === "stacked" ? (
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
          {stacked !== undefined
            ? stacked.map((spans, n) => (
                <Stack
                  key={series[n]?.name}
                  spans={spans}
                  x={x}
                  thick={Math.max(1, Math.min(band * 0.8, 28))}
                  y={y}
                  fill={color(n)}
                  last={(index) =>
                    stacked.slice(n + 1).every((above) => {
                      const span = above[index];
                      return span === undefined || span.to === span.from;
                    })
                  }
                />
              ))
            : kind === "bar"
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
                    down={kind === "area" ? zero : undefined}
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

/** One series of stacked bars. A line of the page parts it from the one below; only the top is rounded. */
function Stack({
  spans,
  x,
  thick,
  y,
  fill,
  last,
}: {
  spans: readonly { from: number; to: number }[];
  x: (index: number) => number;
  thick: number;
  y: (value: number) => number;
  fill: string;
  last: (index: number) => boolean;
}) {
  return spans.map(({ from, to }, index) => {
    if (to === from) return null;
    const low = y(from) - (from === 0 ? 0 : 2);
    const high = Math.min(low - 0.5, y(to));
    const r = last(index) ? Math.min(4, thick / 2, low - high) : 0;
    const left = x(index) - thick / 2;
    return (
      <path
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position
        key={index}
        fill={fill}
        d={`M${left},${low}V${high + r}Q${left},${high} ${left + r},${high}H${left + thick - r}Q${left + thick},${high} ${left + thick},${high + r}V${low}Z`}
      />
    );
  });
}

/** The stretches without a missing value, each by its first and last place. */
export function stretches(
  values: readonly (number | null)[],
): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  values.forEach((value, at) => {
    const last = found.at(-1);
    if (value === null) return;
    if (last !== undefined && last.to === at - 1) last.to = at;
    else found.push({ from: at, to: at });
  });
  return found;
}

function Line({
  values,
  x,
  y,
  stroke,
  at,
  down,
}: {
  values: readonly (number | null)[];
  x: (index: number) => number;
  y: (value: number) => number;
  stroke: string;
  at: number | undefined;
  /** For an area: where it is filled down to. */
  down: number | undefined;
}) {
  // A missing value breaks the line.
  const lines = stretches(values).map(({ from, to }) => ({
    from,
    to,
    d: values
      .slice(from, to + 1)
      .map(
        (value, n) => `${x(from + n).toFixed(1)},${y(value ?? 0).toFixed(1)}`,
      )
      .join("L"),
  }));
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
      {down === undefined
        ? null
        : lines.map(({ from, to, d }) => (
            <path
              key={from}
              d={`M${x(from)},${down}L${d}L${x(to)},${down}Z`}
              fill={stroke}
              fillOpacity={0.14}
            />
          ))}
      <path
        d={lines.map(({ d }) => `M${d}`).join("")}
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
