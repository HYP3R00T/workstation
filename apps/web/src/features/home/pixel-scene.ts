// Home's pixel-art places and the parts of the day they are shown in. Each place is a small world painted in depth
// (the City in `pixel-city.ts`, the open-air places in `pixel-places.ts`) under the light of one part of the day;
// everything comes from fixed seeds, so a place looks the same every time it is drawn.
import { CITY_H, CITY_W, paintCity } from "./pixel-city.ts";
import { LIGHTS, type Slot } from "./pixel-kit.ts";
import { LAND_H, LAND_W } from "./pixel-land.ts";
import { LANDS } from "./pixel-places.ts";

export type { Slot } from "./pixel-kit.ts";

export const SLOTS: readonly Slot[] = [
  "dawn",
  "morning",
  "midday",
  "afternoon",
  "golden",
  "dusk",
  "evening",
  "night",
];

export type Place = "city" | "mountains" | "coast" | "hills";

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

type Picture = {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
};

// Painting a place takes a few hundred milliseconds, so each look is painted once and kept.
const painted = new Map<string, Picture>();

/** A place painted at a part of the day, with its size in pixels. */
export function drawPlace(place: Place, slot: Slot): Picture {
  const key = `${place}:${slot}`;
  const kept = painted.get(key);
  if (kept !== undefined) return kept;
  const picture =
    place === "city"
      ? { data: paintCity(LIGHTS[slot]).data, width: CITY_W, height: CITY_H }
      : {
          data: LANDS[place](LIGHTS[slot]).data,
          width: LAND_W,
          height: LAND_H,
        };
  painted.set(key, picture);
  return picture;
}
