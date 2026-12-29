// The days a studio told of with `ctx.dates`, read from its data, so that they are known while it rests.
import type { StudioDate } from "@workstation/studio-api";
import { z } from "zod";
import { readOpen } from "../../../safety/fence/guard.ts";
import { dataPath, STUDIO_DATES } from "../data-files.ts";

/** The most of one studio's that are looked at. */
const MOST = 500;

const Dates = z.array(
  z
    .object({
      at: z.number(),
      allDay: z.boolean(),
      title: z.string().trim().min(1).max(200),
      attention: z.boolean(),
      done: z.boolean(),
      screen: z.string().max(200),
    })
    .partial()
    .required({ at: true, title: true })
    .catch({ at: 0, title: "?" }),
);

/** None when it told of none, or not in a way that can be read. */
export async function datesIn(dataFolder: string): Promise<StudioDate[]> {
  try {
    const text = await readOpen(dataPath(dataFolder, STUDIO_DATES));
    return Dates.parse(JSON.parse(text)).slice(0, MOST) as StudioDate[];
  } catch {
    return [];
  }
}
