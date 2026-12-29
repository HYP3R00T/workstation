// Home's pixel-art places and the parts of the day they are shown in. A look is painted once, by a worker
// (pixel-painter.ts), and kept.
import type { Slot } from "./pixel-kit.ts";

export type { Slot } from "./pixel-kit.ts";

export type Place = "city" | "mountains" | "coast" | "hills";
export type Look = { place: Place; slot: Slot };

/** The part of the day at `date`, by the clock. */
export function slotOf(date: Date): Slot {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < 5) return "night";
  if (hour < 7) return "dawn";
  if (hour < 10) return "morning";
  if (hour < 14) return "midday";
  if (hour < 17) return "afternoon";
  if (hour < 18.5) return "golden";
  if (hour < 20) return "dusk";
  if (hour < 22.5) return "evening";
  return "night";
}

export type Picture = {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
};

const painted = new Map<string, Picture>();
const waiting = new Map<string, ((picture: Picture) => void)[]>();
let painter: Worker | undefined;

const keyOf = ({ place, slot }: Look) => `${place}:${slot}`;

/** A look that was painted before. */
export const paintedPlace = (look: Look): Picture | undefined =>
  painted.get(keyOf(look));

/** Paints a look and hands it over; the function it gives back stops waiting for it. */
export function paintPlace(
  look: Look,
  done: (picture: Picture) => void,
): () => void {
  const key = keyOf(look);
  const others = waiting.get(key);
  if (others !== undefined) others.push(done);
  else {
    waiting.set(key, [done]);
    painter ??= startPainter();
    painter.postMessage(look);
  }
  return () => {
    const all = waiting.get(key);
    const at = all?.indexOf(done) ?? -1;
    if (at >= 0) all?.splice(at, 1);
  };
}

function startPainter(): Worker {
  const worker = new Worker(new URL("./pixel-painter.ts", import.meta.url), {
    type: "module",
  });
  worker.onmessage = ({
    data: { look, picture },
  }: MessageEvent<{ look: Look; picture: Picture }>) => {
    const key = keyOf(look);
    painted.set(key, picture);
    const all = waiting.get(key) ?? [];
    waiting.delete(key);
    // A worker holds memory, and the next look is hours away.
    if (waiting.size === 0) {
      worker.terminate();
      painter = undefined;
    }
    for (const done of all) done(picture);
  };
  return worker;
}
