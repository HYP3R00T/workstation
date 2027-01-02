// A gliding line of the computer's CPU or memory on a fixed scale from 0 to 100%, in the colour of its level. It is drawn
// from real readings alone (glide.ts), a few seconds late, and only while the page is seen.
import type { LoadSample } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { useEffect, useEffectEvent, useRef } from "react";
import { type Level, levelOf } from "@/lib/level.ts";
import { movesLess } from "@/lib/motion.ts";
import { loadReadings, readingTime } from "@/state/core/load-readings.ts";
import { everyOf, headOf, type Point, shareAt, steadied } from "./glide.ts";

/** What the line says at its dot. */
export type Shown = {
  share: number;
  level: Level;
  /** How long ago that was, while the pointer picks a moment. */
  ago?: number;
};

type Rgb = readonly [number, number, number];

/** The line moves less than a pixel between two of these, so more would only cost. */
const FRAME = 1000 / 30;
/** How often its number may change. */
const TELL = 500;
const SPAN = 5 * 60_000;
const READINGS = 20;
/** Those, and what the curve needs at both ends. */
const NEAR = READINGS + 8;

const SMALL = { stroke: 1.5, dot: 1.9, halo: 3.9, room: 4 };
const LARGE = { stroke: 2, dot: 3, halo: 6, room: 7 };

export function LoadLine({
  share,
  large = false,
  label,
  className,
  onShown,
}: {
  /** The percentage a reading stands for. */
  share: (sample: LoadSample) => number;
  /** Five minutes, and the pointer on it picks a moment; else the last twenty readings. */
  large?: boolean;
  /** What it shows, where no words beside it do. */
  label?: string;
  className?: string;
  /** Told of the value at the dot, twice a second at most. */
  onShown: (shown: Shown) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number>(undefined);
  const shareOf = useEffectEvent(share);
  const tell = useEffectEvent(onShown);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (element == null || context == null) return;
    let frame = 0;
    let drawn = 0;
    let told = 0;
    let steady: number | undefined;
    let colour: Rgb | undefined;
    let target: Rgb = [128, 128, 128];
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (time - drawn < FRAME - 2) return;
      const seconds = Math.min(0.5, (time - drawn) / 1000);
      drawn = time;
      const known = loadReadings();
      const points: Point[] = (large ? known : known.slice(-NEAR)).map(
        (sample) => ({ at: sample.at, share: shareOf(sample) }),
      );
      const still = movesLess();
      const head = headOf(points, readingTime(), still);
      const now = head === undefined ? undefined : shareAt(points, head);
      if (head === undefined || now === undefined) return;
      steady = still ? now : steadied(steady, now, seconds);
      const level = levelOf(steady);
      const due = time - told >= TELL;
      // Read again now and then, for a theme that changed meanwhile.
      if (due || colour === undefined) target = levelColour(element, level);
      colour =
        colour === undefined || still
          ? target
          : eased(colour, target, Math.min(1, seconds * 4));
      const span = large ? SPAN : READINGS * everyOf(points);
      const at = paint(element, context, {
        points,
        head,
        span,
        colour,
        pointer: pointer.current,
        large,
      });
      const picked = at === head ? undefined : shareAt(points, at);
      if (picked !== undefined)
        tell({ share: picked, level: levelOf(picked), ago: head - at });
      else if (due || pointer.current !== undefined)
        tell({ share: now, level });
      if (due) told = time;
    };
    const follow = () => {
      cancelAnimationFrame(frame);
      if (document.visibilityState === "visible")
        frame = requestAnimationFrame(draw);
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", follow);
    };
  }, [large]);
  return (
    <canvas
      ref={canvas}
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
      className={cn("block", className)}
      {...(large
        ? {
            onPointerMove: (event) => {
              const box = event.currentTarget.getBoundingClientRect();
              pointer.current = event.clientX - box.left;
            },
            onPointerLeave: () => {
              pointer.current = undefined;
            },
          }
        : {})}
    />
  );
}

/** A level's colour in the theme, which writes it as #rrggbb. */
function levelColour(element: Element, level: Level): Rgb {
  const text = getComputedStyle(element)
    .getPropertyValue(`--level-${level}`)
    .trim();
  const at = (from: number) => Number.parseInt(text.slice(from, from + 2), 16);
  const rgb: Rgb = [at(1), at(3), at(5)];
  return rgb.some(Number.isNaN) ? [128, 128, 128] : rgb;
}

const eased = (from: Rgb, to: Rgb, part: number): Rgb => [
  from[0] + (to[0] - from[0]) * part,
  from[1] + (to[1] - from[1]) * part,
  from[2] + (to[2] - from[2]) * part,
];

/** Draws it, and returns the moment its dot stands at. */
function paint(
  element: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  {
    points,
    head,
    span,
    colour,
    pointer,
    large,
  }: {
    points: readonly Point[];
    head: number;
    span: number;
    colour: Rgb;
    pointer: number | undefined;
    large: boolean;
  },
): number {
  const { clientWidth: width, clientHeight: height } = element;
  const density = window.devicePixelRatio;
  const [across, down] = [
    Math.round(width * density),
    Math.round(height * density),
  ];
  if (element.width !== across || element.height !== down) {
    element.width = across;
    element.height = down;
  }
  const { stroke, dot, halo, room } = large ? LARGE : SMALL;
  const right = width - room - 1;
  const y = (share: number) =>
    height - room / 2 - 1 - (share / 100) * (height - room - 3);
  const momentAt = (x: number) => head - ((right - x) / right) * span;
  const tint = (alpha: number) =>
    `rgb(${colour.map(Math.round).join(" ")} / ${alpha})`;
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);

  const line = new Path2D();
  const area = new Path2D();
  const steps = Math.max(24, Math.round(right / 1.5));
  let from: number | undefined;
  let to = 0;
  const close = () => {
    if (from === undefined) return;
    area.lineTo(to, height);
    area.lineTo(from, height);
    area.closePath();
    from = undefined;
  };
  for (let i = 0; i <= steps; i++) {
    const x = (right * i) / steps;
    const share = shareAt(points, i === steps ? head : momentAt(x));
    if (share === undefined) {
      close();
      continue;
    }
    if (from === undefined) {
      from = x;
      line.moveTo(x, y(share));
      area.moveTo(x, y(share));
    } else {
      line.lineTo(x, y(share));
      area.lineTo(x, y(share));
    }
    to = x;
  }
  close();

  const below = context.createLinearGradient(0, 0, 0, height);
  below.addColorStop(0, tint(0.2));
  below.addColorStop(1, tint(0));
  context.fillStyle = below;
  context.fill(area);
  const along = context.createLinearGradient(0, 0, right, 0);
  along.addColorStop(0, tint(0.5));
  along.addColorStop(0.5, tint(0.85));
  along.addColorStop(1, tint(1));
  context.strokeStyle = along;
  context.lineWidth = stroke;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke(line);
  // The left end fades out.
  context.globalCompositeOperation = "destination-in";
  const fade = context.createLinearGradient(0, 0, width * 0.24, 0);
  fade.addColorStop(0, "transparent");
  fade.addColorStop(1, "black");
  context.fillStyle = fade;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "source-over";

  const picked =
    pointer === undefined || pointer >= right
      ? undefined
      : momentAt(Math.max(0, pointer));
  const at =
    picked !== undefined && shareAt(points, picked) !== undefined
      ? picked
      : head;
  const share = shareAt(points, at) ?? 0;
  const x = right - ((head - at) / span) * right;
  if (at !== head) {
    context.fillStyle = tint(0.35);
    context.fillRect(x - 0.5, 0, 1, height);
  }
  for (const [radius, alpha] of [
    [halo, 0.22],
    [dot, 1],
  ] as const) {
    context.fillStyle = tint(alpha);
    context.beginPath();
    context.arc(x, y(share), radius, 0, 2 * Math.PI);
    context.fill();
  }
  return at;
}
