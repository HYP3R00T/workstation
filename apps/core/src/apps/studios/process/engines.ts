// The engines a studio brings, as Core uses them (models/media/media.ts): each call goes to the studio's process, and what
// comes back is checked, since the studio wrote it.
import { z } from "zod";
import { given } from "../../../base/shared/given.ts";
import type { Engine, Film, Sound } from "../../../models/media/engine.ts";
import type { EngineCall, EngineInfo, WireFile } from "./wire.ts";

const Dollars = z.number().min(0).max(1000).optional().catch(undefined);
const File = z.object({ base64: z.string(), type: z.string().max(100) });
const Heard = z.object({
  text: z.string(),
  turns: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        speaker: z.string().optional(),
        text: z.string(),
      }),
    )
    .optional(),
  seconds: z.number().min(0).optional(),
  cost: Dollars,
});
const Said = File.extend({ cost: Dollars });
const Look = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("working"),
    share: z.number().min(0).max(1).optional().catch(undefined),
  }),
  z.object({ state: z.literal("done"), film: File, cost: Dollars }),
  z.object({ state: z.literal("failed"), why: z.string(), cost: Dollars }),
]);

const packed = ({ data, type }: Sound): WireFile => ({
  base64: Buffer.from(data).toString("base64"),
  type,
});
const unpacked = ({ base64, type }: WireFile): Sound => ({
  data: Buffer.from(base64, "base64"),
  type,
});
const wired = ({ from, ...film }: Film) => ({
  ...given(film),
  prompt: film.prompt,
  ...(from === undefined ? {} : { from: packed(from) }),
});

export function studioEngines(
  { id, name }: { id: string; name: string },
  infos: readonly EngineInfo[],
  ask: (call: EngineCall, signal?: AbortSignal) => Promise<unknown>,
): Engine[] {
  return infos.map((info) => {
    const engine = info.id;
    const answer = async <T>(
      shape: z.ZodType<T>,
      call: EngineCall,
      signal?: AbortSignal,
    ): Promise<T> => {
      const read = shape.safeParse(await ask(call, signal));
      if (!read.success)
        throw new Error("It answered with something else than it should.");
      return read.data;
    };
    const free = ({ price }: { price?: number }) => ({
      free: price === 0,
      price: Dollars.parse(price),
    });
    return {
      id: `${id}/${engine}`,
      name: info.name.slice(0, 60),
      studio: name,
      ...given({
        hears:
          info.hears &&
          ({
            ...free(info.hears),
            run: async (sound, { language, signal }) =>
              given(
                await answer(
                  Heard,
                  {
                    engine,
                    do: "hear",
                    sound: packed(sound),
                    ...given({ language }),
                  },
                  signal,
                ),
              ) as Awaited<ReturnType<NonNullable<Engine["hears"]>["run"]>>,
          } satisfies Engine["hears"]),
        speaks:
          info.speaks &&
          ({
            ...free(info.speaks),
            most: Math.max(200, info.speaks.most ?? 4000),
            run: async (text, { voice, signal }) => {
              const { cost, ...file } = await answer(
                Said,
                { engine, do: "speak", text, ...given({ voice }) },
                signal,
              );
              return { ...unpacked(file), ...given({ cost }) };
            },
          } satisfies Engine["speaks"]),
        films:
          info.films &&
          ({
            free: false,
            price: (film) =>
              answer(Dollars, { engine, do: "price", film: wired(film) }),
            start: (film, key) =>
              answer(z.string().min(1).max(1000), {
                engine,
                do: "start",
                film: wired(film),
                key,
              }),
            look: async (job) => {
              const now = await answer(Look, { engine, do: "look", job });
              return now.state === "done"
                ? { ...now, film: unpacked(now.film) }
                : now;
            },
            ...(info.films.stops
              ? {
                  stop: (job: string) =>
                    answer(z.boolean(), { engine, do: "stop", job }),
                }
              : {}),
          } satisfies Engine["films"]),
      }),
    };
  });
}
