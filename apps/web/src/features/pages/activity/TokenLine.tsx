// Tokens over the period as one smooth line. Pointing at it says the hour, day or week and its tokens; a click keeps to
// that part. The arrow keys go along it.
import type { WorkPage } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type KeyboardEvent, useId, useState } from "react";
import { choose, type Filters } from "./filters.ts";
import { curve, dateText, partText, timeText, tokensText } from "./words.ts";

const WIDTH = 1000;
const HEIGHT = 116;
/** Room over the highest point and under the lowest. */
const TOP = 10;
const FLOOR = HEIGHT - 4;

export function TokenLine({
  line,
  step,
  part,
  now,
}: {
  line: WorkPage["line"];
  step: WorkPage["step"];
  part: Filters["part"];
  now: number;
}) {
  const fill = useId();
  const [over, setOver] = useState<number>();
  if (line.length < 2) return null;
  const last = line.length - 1;
  const most = Math.max(1, ...line.map(({ tokens }) => tokens));
  const x = (index: number) => (index / last) * WIDTH;
  const y = (tokens: number) => FLOOR - (tokens / most) * (FLOOR - TOP);
  const path = curve(line.map(({ tokens }, index) => [x(index), y(tokens)]));
  const picked = line.findIndex(({ at }) => at === part?.from);
  const shown = over ?? (picked === -1 ? last : picked);
  const point = line[shown];
  const told = (index: number) => {
    const one = line[index];
    return one === undefined
      ? ""
      : `${partText(one, step, now)}: ${tokensText(one.tokens)} tokens`;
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
  return (
    <div className="mt-7">
      <div className="relative h-29" onPointerLeave={() => setOver(undefined)}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden
          className="size-full overflow-visible"
        >
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--level-0)" stopOpacity="0.2" />
              <stop offset="1" stopColor="var(--level-0)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d={`${path}L${WIDTH} ${HEIGHT}L0 ${HEIGHT}Z`}
            fill={`url(#${fill})`}
          />
          <path
            d={path}
            fill="none"
            stroke="var(--level-0)"
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {point === undefined ? null : (
          <>
            <span
              className="pointer-events-none absolute size-[9px] -translate-1/2 rounded-full bg-[var(--level-0)] shadow-[0_0_0_4px_color-mix(in_srgb,var(--level-0)_22%,transparent)]"
              style={{
                left: `${(shown / last) * 100}%`,
                top: `${(y(point.tokens) / HEIGHT) * 100}%`,
              }}
            />
            {over === undefined ? null : (
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute -top-6 text-[13px] whitespace-nowrap tabular-nums",
                  // At the ends it stays inside.
                  shown / last < 0.15
                    ? ""
                    : shown / last > 0.85
                      ? "-translate-x-full"
                      : "-translate-x-1/2",
                )}
                style={{ left: `${(shown / last) * 100}%` }}
              >
                {told(shown)}
              </span>
            )}
          </>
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
              tabIndex={index === shown ? 0 : -1}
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
    </div>
  );
}
