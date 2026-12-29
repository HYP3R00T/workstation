// Paints Home's places, in a worker: one takes a few hundred milliseconds, in which the page would stand still.
// pixel-scene.ts asks it. Each place is a small world painted in depth (the City in `pixel-city.ts`, the open-air places
// in `pixel-places.ts`) under the light of one part of the day; everything comes from fixed seeds, so a place looks the
// same every time it is drawn.
import { CITY_H, CITY_W, paintCity } from "./pixel-city.ts";
import { LIGHTS } from "./pixel-kit.ts";
import { LAND_H, LAND_W } from "./pixel-land.ts";
import { LANDS } from "./pixel-places.ts";
import type { Look, Picture } from "./pixel-scene.ts";

function paint({ place, slot }: Look): Picture {
  return place === "city"
    ? { data: paintCity(LIGHTS[slot]).data, width: CITY_W, height: CITY_H }
    : { data: LANDS[place](LIGHTS[slot]).data, width: LAND_W, height: LAND_H };
}

self.onmessage = ({ data: look }: MessageEvent<Look>) => {
  const picture = paint(look);
  self.postMessage({ look, picture }, { transfer: [picture.data.buffer] });
};
