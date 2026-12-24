// One thing on the canvas, drawn.
import { cn } from "@workstation/ui";
import type { ReactNode } from "react";
import { boxOf, type CanvasItem, pathOf } from "../canvas-items.ts";
import { type Tint, tintColor, tintFill } from "../tint.ts";

const ink = (color: Tint | undefined) =>
  color === undefined ? "var(--foreground)" : tintColor(color);

/** Its text while it is written, filling the thing. */
export function TextField({
  text,
  onDone,
  className,
}: {
  text: string;
  onDone(text: string): void;
  className?: string;
}) {
  return (
    <textarea
      // biome-ignore lint/a11y/noAutofocus: it was opened for writing
      autoFocus
      aria-label="Text"
      defaultValue={text}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => onDone(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || (event.key === "Enter" && event.ctrlKey))
          event.currentTarget.blur();
      }}
      className={cn(
        "size-full resize-none bg-transparent outline-none",
        className,
      )}
    />
  );
}

export function ItemView({
  item,
  field,
}: {
  item: CanvasItem;
  /** In place of its text while it is written. */
  field?: ReactNode;
}) {
  if (item.kind === "stroke") {
    const path = pathOf(item.points);
    return (
      <>
        <path d={path} fill="none" stroke="transparent" strokeWidth={14} />
        <path
          d={path}
          fill="none"
          stroke={ink(item.color)}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    );
  }
  if (item.kind === "arrow") {
    const { x, y, w, h } = item;
    const angle = Math.atan2(h, w);
    const tip = (by: number) =>
      `${x + w - 13 * Math.cos(angle + by)},${y + h - 13 * Math.sin(angle + by)}`;
    const path = `M${x},${y}L${x + w},${y + h}M${tip(0.45)}L${x + w},${y + h}L${tip(-0.45)}`;
    return (
      <>
        <path d={path} fill="none" stroke="transparent" strokeWidth={14} />
        <path
          d={path}
          fill="none"
          stroke={ink(item.color)}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    );
  }
  const { x, y, w, h } = boxOf(item);
  const outline = {
    fill: item.color === undefined ? "var(--background)" : tintFill(item.color),
    stroke: ink(item.color),
    strokeWidth: 2,
  };
  const text = field ?? item.text;
  return (
    <>
      {item.kind === "box" ? (
        <rect {...{ x, y }} width={w} height={h} rx={8} {...outline} />
      ) : item.kind === "ellipse" ? (
        <ellipse
          cx={x + w / 2}
          cy={y + h / 2}
          rx={w / 2}
          ry={h / 2}
          {...outline}
        />
      ) : null}
      {item.kind !== "note" && (text === undefined || text === "") ? null : (
        <foreignObject {...{ x, y }} width={w} height={h}>
          {item.kind === "note" ? (
            <div
              className="size-full overflow-hidden rounded-md p-2.5 text-sm leading-snug wrap-break-word whitespace-pre-wrap text-foreground shadow-xs"
              style={{ background: tintFill(item.color ?? 4) }}
            >
              {text}
            </div>
          ) : (
            <div className="flex size-full items-center justify-center overflow-hidden p-2 text-center text-sm wrap-break-word whitespace-pre-wrap text-foreground">
              {field === undefined ? <span>{text}</span> : field}
            </div>
          )}
        </foreignObject>
      )}
    </>
  );
}
