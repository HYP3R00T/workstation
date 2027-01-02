// Tokens over the period as smooth layers in the colours of what they are grouped by. Pointing at it says what the hour,
// day or week is made of; a click keeps to that part. The arrow keys go along it.
import type { WorkFilter, WorkPage } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import {
  COLORS,
  colorOf,
  coloured,
  GRAY,
  keep,
  kept,
  layerKind,
} from "./colors.ts";
import { choose, type Filters } from "./filters.ts";
import { fullName, type ThingOf } from "./things.tsx";
import { curve, dateText, partText, timeText, tokensText } from "./words.ts";

const WIDTH = 1000;
const HEIGHT = 150;
/** Room over the highest point and under the lowest. */
const TOP = 8;
const FLOOR = HEIGHT - 1;
/** From the bottom to the top. */
const PAINTED = [...COLORS, GRAY];
/** How many are named for one part. */
const NAMED = 7;

/** Whether no filter leaves anything out of the period. */
const wholePeriod = (filter: WorkFilter): boolean =>
  (["project", "model", "account", "by", "failed", "q"] as const).every(
    (one) => filter[one] === undefined,
  );

export function TokenLine({
  page: { filter, line, step, layers },
  part,
  now,
  thingOf,
}: {
  page: WorkPage;
  part: Filters["part"];
  now: number;
  thingOf: ThingOf;
}) {
  const [over, setOver] = useState<number>();
  const kind = layerKind(filter.group);
  const all = wholePeriod(filter);
  const had = kept.use();
  const colors = useMemo(
    () => coloured(had, kind, layers, all),
    [had, kind, layers, all],
  );
  useEffect(() => keep(colors), [colors]);
  if (line.length < 2) return null;

  const last = line.length - 1;
  const most = Math.max(1, ...line.map(({ tokens }) => tokens));
  const x = (index: number) => (index / last) * WIDTH;
  const y = (tokens: number) => FLOOR - (tokens / most) * (FLOOR - TOP);
  const thing = (key: string) =>
    thingOf(kind, layers.find((layer) => layer.key === key) ?? { key });
  // Each colour is a layer, always in the same order, and all that is gray one on top of them.
  const painted = new Map<string, string[]>();
  for (const { key } of layers) {
    const color = colorOf(colors, kind, key);
    painted.set(color, [...(painted.get(color) ?? []), key]);
  }
  const order = [...painted.keys()].sort(
    (a, b) => PAINTED.indexOf(a) - PAINTED.indexOf(b),
  );
  const tops = line.map(() => 0);
  const shapes = order.map((color) => {
    const keys = new Set(painted.get(color));
    const under = tops.map((top, index) => [x(index), y(top)] as const);
    for (const [index, { parts }] of line.entries())
      for (const { key, tokens } of parts)
        if (keys.has(key)) tops[index] = (tops[index] ?? 0) + tokens;
    const edge = curve(tops.map((top, index) => [x(index), y(top)]));
    return {
      ...{ color, edge },
      area: `${edge}${curve(under.toReversed()).replace("M", "L")}Z`,
      name:
        keys.size === 1
          ? fullName(thing([...keys][0] ?? ""))
          : "Everything else",
    };
  });
  const picked = line.findIndex(({ at }) => at === part?.from);
  const shown = over ?? (picked === -1 ? undefined : picked);
  const told = (index: number) => {
    const one = line[index];
    return one === undefined
      ? ""
      : `${partText(one, step, now)}: ${[
          `${tokensText(one.tokens)} tokens`,
          ...one.parts
            .slice(0, NAMED)
            .map(
              ({ key, tokens }) =>
                `${fullName(thing(key))} ${tokensText(tokens)}`,
            ),
        ].join(", ")}`;
  };
  const label = (index: number) => {
    const at = line[index]?.at ?? 0;
    return step === "hour"
      ? timeText(at)
      : index === last && step === "day"
        ? "Today"
        : dateText(at);
  };
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const to =
      event.key === "ArrowLeft"
        ? event.currentTarget.previousElementSibling
        : event.key === "ArrowRight"
          ? event.currentTarget.nextElementSibling
          : null;
    if (to instanceof HTMLElement) {
      event.preventDefault();
      to.focus();
    }
  };
  const left = shown === undefined ? 0 : (shown / last) * 100;
  const pointed = over === undefined ? undefined : line[over];
  return (
    <div className="mt-6">
      <div
        className="relative h-37.5"
        onPointerLeave={() => setOver(undefined)}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden
          className="size-full overflow-visible"
        >
          {shapes.map(({ color, area }) => (
            <path key={color} d={area} fill={color} fillOpacity="0.3" />
          ))}
          {/* The lowest last: where the ones over it have nothing, its own line shows. */}
          {shapes.toReversed().map(({ color, edge }) => (
            <path
              key={color}
              d={edge}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {shown === undefined ? null : (
          <span
            className="pointer-events-none absolute inset-y-0 w-px bg-foreground/35"
            style={{ left: `${left}%` }}
          />
        )}
        {pointed === undefined ? null : (
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute top-0 z-10 w-72 max-w-[70vw] rounded-xl bg-popover px-3.5 py-2.5 text-[13.5px] text-popover-foreground tabular-nums shadow-lg",
              left > 50 ? "-translate-x-[calc(100%+0.75rem)]" : "translate-x-3",
            )}
            style={{ left: `${left}%` }}
          >
            <div className="flex justify-between gap-4 pb-1 font-medium">
              <span>{partText(pointed, step, now)}</span>
              <span>{tokensText(pointed.tokens)}</span>
            </div>
            {pointed.parts.slice(0, NAMED).map(({ key, tokens }) => (
              <div key={key} className="flex items-center gap-2.5 py-0.5">
                <i
                  className="size-[9px] shrink-0 rounded-[3px]"
                  style={{ background: colorOf(colors, kind, key) }}
                />
                {thing(key).icon("size-4")}
                <span className="min-w-0 flex-1 truncate">
                  {fullName(thing(key))}
                </span>
                <span className="text-muted-foreground">
                  {tokensText(tokens)}
                </span>
              </div>
            ))}
            {pointed.parts.length > NAMED ? (
              <div className="py-0.5 text-muted-foreground">
                {pointed.parts.length - NAMED} more
              </div>
            ) : null}
          </div>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form */}
        <div
          role="group"
          aria-label="Tokens over the period"
          className="absolute inset-0 flex"
        >
          {line.map((one, index) => (
            <button
              key={one.at}
              type="button"
              aria-label={told(index)}
              aria-pressed={index === picked}
              tabIndex={index === (shown ?? last) ? 0 : -1}
              // Each point in the middle of its own part; the first and the last have only half of one.
              className="h-full min-w-0 flex-2 rounded-md outline-none first:flex-1 last:flex-1 focus-visible:ring-2 focus-visible:ring-ring"
              onPointerEnter={() => setOver(index)}
              onFocus={() => setOver(index)}
              onBlur={() => setOver(undefined)}
              onKeyDown={move}
              onClick={() =>
                choose({
                  part:
                    index === picked
                      ? undefined
                      : {
                          from: one.at,
                          to: one.to,
                          label: partText(one, step, now),
                        },
                })
              }
            />
          ))}
        </div>
      </div>
      <div
        aria-hidden
        className="mt-1.5 flex justify-between text-[12.5px] text-muted-foreground tabular-nums"
      >
        <span>{label(0)}</span>
        {line.length < 5 ? null : <span>{label(Math.round(last / 2))}</span>}
        <span>{label(last)}</span>
      </div>
      <ul
        aria-label="Colours"
        className="mt-2.5 flex flex-wrap gap-x-4.5 gap-y-1 text-[13px] text-muted-foreground"
      >
        {shapes.map(({ color, name }) => (
          <li key={color} className="flex min-w-0 items-center gap-2">
            <i
              className="size-[9px] shrink-0 rounded-[3px]"
              style={{ background: color }}
            />
            <span className="truncate">{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
